// The weekly market (docs/archive/design/v5-play.md §4.5, §11.4): the song priority ticket and the weekly
// lottery, over the market's tables (`store.ts`) and the economy's wallet (`MarketWalletKey`,
// looked up at each use).
//
// * One service is one Space's market: its rows (`MarketStore.forSpace`) and its config, read at
//   each use (a Space's settings apply without a restart); `markets.ts` keeps one per Space and one
//   more for the song priority ticket, which is everyone's (`trades` / `songs` say which parts run).
// * Everything that writes runs in turn (`#turns`): a purchase and the periodic pass (`tick`). The
//   times it acts on are derived from the config and the times kept in the tables, so a restart
//   picks up where it was: a step that stopped half way (a purchase not marked paid) is finished
//   from the rows.
// * The lottery: tickets are sold for the week until the draw; a person holds at most
//   `lottery_per_week`. At the draw, fewer than `lottery_min_buyers` different buyers refunds
//   everyone; else one ticket is drawn with the system CSPRNG (so a person's chance is their share
//   of the tickets), the winner is paid `lottery_prize_share` of the pot and the rest stays burned.
// * She cannot buy a ticket or win: her own accounts are refused before anything is charged.
//   She is told what happened (a draw) so she can say something in her own words; the
//   song priority ticket is never mentioned to her.
// * The song priority ticket: each charge is a row (`market_song_tickets`) written before the
//   wallet is asked, marked used when its song starts being sung (`consume`) or given back. The
//   pass gives back a ticket neither used nor held by the singer's set list after a grace period,
//   so a charge that stopped half way, anywhere, goes back.
// * Turning the lottery off refunds the open week. `migrations.ts` has the SQL that does the same
//   when the plugin is removed.

import { randomInt } from "node:crypto";
import { errorMessage, type Logger, SerialQueue } from "@miyoria/runtime/kernel";
import {
  type AccountRef,
  DEFAULT_CURRENCY,
  MARKET_REASONS,
  type MarketCharge,
  type MarketWallet,
  newId,
  type PersonId,
  type PictureFile,
  type Pictures,
  type SongPriority,
  type SongPriorityTerms,
  type SongTickets,
  type Timestamp,
  toTimestamp,
} from "@miyoria/types";
import type { MarketConfig } from "./config.js";
import { lotteryNote } from "./notes.js";
import { type CommandReplyLike, lotteryNotice, lotteryResultNotice } from "./notices.js";
import { drawPicture, drawPictureData, lotteryPictureData, withPicture } from "./pictures.js";
import type { LotteryWeek, MarketStore, Ticket, WeekStatus } from "./store.js";
import { dayStartMs, localDay, MINUTE_MS, nextSlot } from "./time.js";

/** A step that stopped this long ago with nothing after it is settled by the pass. */
export const STALE_MS = 2 * MINUTE_MS;
/**
 * How long after its charge a song priority ticket whose song the set list does not hold is given
 * back: a request still between its charge and its listing is not raced.
 */
export const SONG_TICKET_GRACE_MS = 5 * MINUTE_MS;
/** How many past weeks the history keeps. */
const HISTORY = 20;
const NOT_KNOWN = "她還不認識你,先和她說說話吧";
const NO_WALLET = "錢包現在打不開";
const HER_OWN = "她自己不能參加";

/** A refusal with a sentence for the person and the HTTP status it maps to. */
export interface MarketRefusal {
  ok: false;
  status: 400 | 402 | 403 | 404 | 409 | 429 | 503;
  message: string;
}

const refuse = (status: MarketRefusal["status"], message: string): MarketRefusal => ({
  ok: false,
  status,
  message,
});

export type BuyResult =
  | {
      ok: true;
      count: number;
      mine: number;
      charged: number;
      balance: number | null;
      again: boolean;
    }
  | MarketRefusal;

export interface LotteryView {
  currency: string;
  running: boolean;
  price: number;
  per_person: number;
  min_buyers: number;
  prize_share: number;
  week: number;
  state: WeekStatus;
  draw_at: Timestamp;
  tickets: number;
  buyers: number;
  pot: number;
  mine: { tickets: number } | null;
  last: {
    week: number;
    state: "drawn" | "refunded";
    drawn_at: Timestamp | null;
    tickets: number;
    buyers: number;
    pot: number;
    prize: number;
    burned: number;
    winner: string | null;
  } | null;
}

export interface MyTickets {
  week: number;
  draw_at: Timestamp;
  tickets: number;
  paid: number;
  state: WeekStatus;
  won: boolean;
  prize: number;
}

export interface MarketHistory {
  weeks: NonNullable<LotteryView["last"]>[];
}

export interface MarketDeps {
  /** The config, or where to read it at each use (a Space's settings apply without a restart). */
  config: MarketConfig | (() => MarketConfig);
  /** The tables, as seen from the Space this market runs in (`MarketStore.forSpace`). */
  store: MarketStore;
  /**
   * Its lottery runs only with a channel of its own: every Space but the primary, and the primary
   * too when the cluster names a lottery channel (it is then some server's, and runs there). So a
   * server where nobody set the market up sells nothing, and the one lottery of before runs once
   * (the primary without a channel only when none was ever set).
   */
  secondary?: boolean;
  /** Whether this market runs the lottery (default true). */
  trades?: boolean;
  /** Whether this market sells and settles the song priority tickets (default true). */
  songs?: boolean;
  /** The economy's wallet, looked up at each use (the economy may restart). */
  wallet: () => MarketWallet | null;
  now: () => number;
  /** Her own accounts: she cannot buy or win. */
  isSelf: (account: AccountRef) => boolean;
  /** Posts a notice in a channel; the message id, or `null` when it could not. */
  post: (channel: string, reply: CommandReplyLike) => Promise<string | null>;
  /** Something she hears, as a note she may react to. */
  tell: (summary: string, key: string, person: PersonId | null) => void;
  log: Pick<Logger, "info" | "warn">;
  /** An integer in [0, n) (the system CSPRNG unless a test pins it). */
  randomInt?: (n: number) => number;
  /** The site's origin, for the link under the lottery's notice; `null` = no site configured. */
  site?: () => string | null;
  /** The picture renderer (`PicturesKey`), looked up at each use; absent: text cards only. */
  pictures?: () => Pictures | null;
  /**
   * The singer's set list (`SongTicketsKey`), looked up at each use; absent or `null`: no song
   * priority ticket is given back by the pass (it cannot tell which are still waiting).
   */
  songTickets?: () => SongTickets | null;
}

/** Throws when a ledger call did not go through, so the pass tries again. */
class Unsettled extends Error {}

export class MarketService {
  readonly #d: MarketDeps;
  readonly #turns = new SerialQueue();

  constructor(deps: MarketDeps) {
    this.#d = deps;
  }

  /** The config in force now. */
  get config(): MarketConfig {
    return this.#c();
  }

  #c(): MarketConfig {
    const c = this.#d.config;
    return typeof c === "function" ? c() : c;
  }

  /** Whether the lottery sells tickets: on, and for a secondary Space with its own channel. */
  lotteryRunning(): boolean {
    const c = this.#c();
    return c.lottery && (this.#d.secondary !== true || c.lottery_channel !== "");
  }

  #now(): number {
    return this.#d.now();
  }

  #wallet(): MarketWallet | null {
    return this.#d.wallet();
  }

  #currency(): string {
    return this.#wallet()?.currency ?? DEFAULT_CURRENCY;
  }

  #offset(): number {
    return this.#c().utc_offset_minutes;
  }

  #refusal(charge: Exclude<MarketCharge, { ok: true }>, what: string): MarketRefusal {
    switch (charge.reason) {
      case "insufficient": {
        const have = charge.balance === null ? "" : `,你有 ${charge.balance}`;
        return refuse(402, `${this.#currency()}不夠${what}${have}`);
      }
      case "capped":
        return refuse(429, charge.message);
      case "refused":
        return refuse(charge.message === NOT_KNOWN ? 403 : 409, charge.message);
    }
  }

  // ---- the song priority ticket -------------------------------------------------------------

  /** The port the singer asks (`SongPriorityKey`). */
  readonly songPriority: SongPriority = {
    terms: (): SongPriorityTerms | null => {
      const c = this.#c();
      if (c.song_priority_per_day === 0) return null;
      return {
        price: c.song_priority,
        per_day: c.song_priority_per_day,
        currency: this.#currency(),
      };
    },
    // The row goes in before the wallet is asked, so a charge that stopped half way (Core stopped,
    // the singer never listed the song) is found by the pass (`#songTicketPass`) and given back.
    // The price and the day's limit are everyone's; the row records the Space whose queue the
    // ticket is used in.
    charge: async (account, key, ref, space) => {
      const c = this.#c();
      if (c.song_priority_per_day === 0) return { ok: false, message: "現在沒有賣點歌優先券" };
      if (this.#d.isSelf(account)) return { ok: false, message: HER_OWN };
      const wallet = this.#wallet();
      if (wallet === null) return { ok: false, message: NO_WALLET };
      const who = await wallet.member(account);
      if (who === null) return { ok: false, message: NOT_KNOWN };
      const now = this.#now();
      this.#d.store.addSongTicket(
        { key, person: who.person, account, amount: c.song_priority },
        now,
        space ?? null,
      );
      const since = toTimestamp(dayStartMs(localDay(now, this.#offset()), this.#offset()));
      const charge = await wallet.charge(
        account,
        c.song_priority,
        MARKET_REASONS.songPriority,
        key,
        ref,
        { since, limit: c.song_priority_per_day },
      );
      if (charge.ok) {
        this.#d.store.setSongTicket(key, "charged", ["charging"], this.#now());
        return { ok: true, balance: charge.balance };
      }
      this.#d.store.setSongTicket(key, "void", ["charging"], this.#now());
      if (charge.reason === "capped") {
        return { ok: false, message: `點歌優先券一天最多用 ${c.song_priority_per_day} 張` };
      }
      return { ok: false, message: this.#refusal(charge, `(優先券要 ${c.song_priority})`).message };
    },
    // Without the wallet nothing went back: it throws, so the singer keeps the key and tries again
    // (answering 0 would read as "nothing to give back" and the ticket would be lost).
    refund: async (account, key) => {
      const wallet = this.#wallet();
      if (wallet === null) throw new Unsettled(NO_WALLET);
      const coins = await wallet.refund(account, MARKET_REASONS.songPriority, key);
      this.#d.store.setSongTicket(key, "refunded", ["charging", "charged"], this.#now());
      return coins;
    },
    // A ticket of before the table (no row) has nothing to mark: the singer's own refunds cover it.
    consume: (key) => {
      if (!this.#d.store.setSongTicket(key, "consumed", ["charging", "charged"], this.#now())) {
        const was = this.#d.store.songTicket(key)?.status ?? null;
        if (was === "refunded") {
          this.#d.log.warn({ key }, "market: a song was sung after its ticket was given back");
        }
      }
    },
  };

  /**
   * The song priority tickets neither used nor given back, `SONG_TICKET_GRACE_MS` after they were
   * charged: given back when the singer's set list does not hold their song (it was never listed,
   * it ended without being sung, it left the history with its refund due). Without the singer, or
   * before it read its set list back, nothing is decided. What went back is kept as `refunded`; a
   * charge that never happened gives back nothing and is kept so too.
   */
  async #songTicketPass(signal?: AbortSignal): Promise<void> {
    const store = this.#d.store;
    const open = store.openSongTickets(this.#now() - SONG_TICKET_GRACE_MS);
    if (open.length === 0) return;
    const songs = this.#d.songTickets?.() ?? null;
    if (songs === null) return;
    const wallet = this.#wallet();
    if (wallet === null) throw new Unsettled("no wallet");
    for (const t of open) {
      if (signal?.aborted) return;
      const held = songs.holds(t.key);
      if (held !== false) continue;
      const coins = await wallet.refund(t.account, MARKET_REASONS.songPriority, t.key);
      store.setSongTicket(t.key, "refunded", ["charging", "charged"], this.#now());
      this.#d.log.info(
        { key: t.key, person: t.person, coins },
        "market: a song priority ticket with no song was given back",
      );
    }
  }

  // ---- times --------------------------------------------------------------------------------

  /** The lottery week being sold now: the next draw strictly after `now`. */
  #lotteryWeek(now: number): { week: number; drawAt: number } {
    const c = this.#c();
    const at = { weekday: c.lottery_weekday, time: c.lottery_time };
    const drawAt = nextSlot(at, now, this.#offset());
    return { week: localDay(drawAt, this.#offset()), drawAt };
  }

  // ---- the lottery: buying ------------------------------------------------------------------

  /** `count` tickets of this week for `account`; `key` makes a retry the same purchase. */
  buyTickets(account: AccountRef, count: number, key: string): Promise<BuyResult> {
    const c = this.#c();
    if (!Number.isSafeInteger(count) || count < 1 || count > c.lottery_per_week) {
      return Promise.resolve(refuse(400, `一次可以買 1 到 ${c.lottery_per_week} 張`));
    }
    if (!this.lotteryRunning()) return Promise.resolve(refuse(409, "現在沒有樂透"));
    if (this.#d.isSelf(account)) return Promise.resolve(refuse(403, HER_OWN));
    return this.#turns.run(async (): Promise<BuyResult> => {
      const wallet = this.#wallet();
      if (wallet === null) return refuse(503, NO_WALLET);
      const who = await wallet.member(account);
      if (who === null) return refuse(403, NOT_KNOWN);
      const store = this.#d.store;
      let ticket = store.ticketByKey(who.person, key);
      const now = this.#now();
      if (ticket?.status === "refunded") return refuse(409, "這筆已經退回了,請再試一次");
      if (ticket?.status === "paid") {
        const balance = await wallet.balance(account);
        const mine = store.ticketCount(ticket.week, who.person);
        return { ok: true, count: ticket.count, mine, charged: 0, balance, again: true };
      }
      if (ticket === null) {
        const { week, drawAt } = this.#lotteryWeek(now);
        const open = store.ensureWeek(week, drawAt);
        if (open.status !== "open") return refuse(409, "這週的樂透已經開過了,下週再來");
        ticket = store.addTicket(
          {
            id: newId(),
            week,
            person: who.person,
            account,
            name: who.name,
            key,
            count,
            amount: count * c.lottery_price,
          },
          c.lottery_per_week,
          now,
        );
        if (ticket === null) {
          const have = store.ticketCount(week, who.person);
          return refuse(429, `一個人一週最多 ${c.lottery_per_week} 張,你已經有 ${have} 張`);
        }
      }
      const charge = await wallet.charge(
        account,
        ticket.amount,
        MARKET_REASONS.lotteryTicket,
        ticket.id,
        `lottery:${ticket.week}:${ticket.count}`,
      );
      if (!charge.ok) {
        store.dropTicket(ticket.id);
        return this.#refusal(charge, `(${ticket.count} 張要 ${ticket.amount})`);
      }
      store.setTicket(ticket.id, "paid", now);
      return {
        ok: true,
        count: ticket.count,
        mine: store.ticketCount(ticket.week, who.person),
        charged: ticket.amount,
        balance: charge.balance,
        again: false,
      };
    });
  }

  // ---- views --------------------------------------------------------------------------------

  // ---- pictures (best-effort, never part of a money step) ---------------------------------

  /** The lottery week's picture for `view` (its `mine` included); `null` without a picture. */
  lotteryPicture(view: LotteryView): Promise<PictureFile | null> {
    return drawPicture(this.#d.pictures?.(), "lottery", lotteryPictureData(view, this.#c()));
  }

  /**
   * Posts a notice with its picture above it; when the post with the picture does not go (the
   * channel takes no files, say), the text card alone. The message id, or `null`.
   */
  async #postNotice(
    channel: string,
    reply: CommandReplyLike,
    picture: PictureFile | null,
  ): Promise<string | null> {
    if (picture !== null) {
      const id = await this.#d.post(channel, withPicture(reply, picture));
      if (id !== null) return id;
    }
    return this.#d.post(channel, reply);
  }

  #lastWeek(): LotteryView["last"] {
    const w = this.#d.store
      .pastWeeks(5)
      .find((x) => x.status === "drawn" || x.status === "refunded");
    if (w === undefined) return null;
    return {
      week: w.week,
      state: w.status as "drawn" | "refunded",
      drawn_at: w.drawn_at,
      tickets: w.tickets,
      buyers: w.buyers,
      pot: w.pot,
      prize: w.prize,
      burned: w.burned,
      winner: w.winner?.name ?? null,
    };
  }

  async lotteryView(account: AccountRef | null): Promise<LotteryView> {
    const c = this.#c();
    const now = this.#now();
    const { week, drawAt } = this.#lotteryWeek(now);
    const row = this.#d.store.week(week);
    const tickets = this.#d.store.tickets(week);
    let mine: LotteryView["mine"] = null;
    if (account !== null) {
      const who = await this.#wallet()?.member(account);
      if (who) mine = { tickets: this.#d.store.ticketCount(week, who.person) };
    }
    return {
      currency: this.#currency(),
      running: this.lotteryRunning(),
      price: c.lottery_price,
      per_person: c.lottery_per_week,
      min_buyers: c.lottery_min_buyers,
      prize_share: c.lottery_prize_share,
      week,
      state: row?.status ?? "open",
      draw_at: row?.draw_at ?? toTimestamp(drawAt),
      tickets: tickets.reduce((n, t) => n + t.count, 0),
      buyers: new Set(tickets.map((t) => t.person)).size,
      pot: tickets.reduce((n, t) => n + t.amount, 0),
      mine,
      last: this.#lastWeek(),
    };
  }

  /** The weeks `account` bought tickets in, newest first. */
  async myTickets(account: AccountRef, limit = 10): Promise<MyTickets[]> {
    const who = await this.#wallet()?.member(account);
    if (!who) return [];
    const { week: current, drawAt } = this.#lotteryWeek(this.#now());
    const weeks = [this.#d.store.week(current), ...this.#d.store.pastWeeks(HISTORY)].filter(
      (w): w is LotteryWeek => w !== null,
    );
    const out: MyTickets[] = [];
    const seen = new Set<number>();
    for (const w of weeks) {
      if (seen.has(w.week)) continue;
      seen.add(w.week);
      const own = this.#d.store
        .tickets(w.week, ["paid", "refunded"])
        .filter((t) => t.person === who.person);
      if (own.length === 0) continue;
      const won = w.winner?.person === who.person && w.status === "drawn";
      out.push({
        week: w.week,
        draw_at: w.week === current ? toTimestamp(drawAt) : w.draw_at,
        tickets: own.reduce((n, t) => n + t.count, 0),
        paid: own.filter((t) => t.status === "paid").reduce((n, t) => n + t.amount, 0),
        state: w.status,
        won,
        prize: won ? w.prize : 0,
      });
      if (out.length >= limit) break;
    }
    return out;
  }

  // ---- the owner ----------------------------------------------------------------------------

  /** Draws the week being sold now; a refusal when it is not being sold. */
  async drawNow(): Promise<{ ok: true } | MarketRefusal> {
    const done = await this.#turns.run(async () => {
      const { week } = this.#lotteryWeek(this.#now());
      if (this.#d.store.week(week)?.status !== "open") return false;
      // Drawn by the next pass as if its time had come.
      this.#early.add(week);
      return true;
    });
    if (!done) return refuse(409, "這週的樂透沒有在賣");
    await this.tick();
    return { ok: true };
  }

  /** Weeks the owner asked to draw now, before their time. */
  readonly #early = new Set<number>();

  history(): MarketHistory {
    const weeks = this.#d.store
      .pastWeeks(HISTORY)
      .filter((w) => w.status === "drawn" || w.status === "refunded")
      .map((w) => ({
        week: w.week,
        state: w.status as "drawn" | "refunded",
        drawn_at: w.drawn_at,
        tickets: w.tickets,
        buyers: w.buyers,
        pot: w.pot,
        prize: w.prize,
        burned: w.burned,
        winner: w.winner?.name ?? null,
      }));
    return { weeks };
  }

  // ---- the pass -----------------------------------------------------------------------------

  /** Everything that is due now: the lottery's draw and notices, the song priority tickets. */
  tick(signal?: AbortSignal): Promise<void> {
    return this.#turns.run(async () => {
      const trades = this.#d.trades !== false;
      const songs = this.#d.songs !== false;
      for (const [name, step] of [
        ...(trades ? ([["lottery", () => this.#lotteryPass(signal)]] as const) : []),
        ...(songs ? ([["song tickets", () => this.#songTicketPass(signal)]] as const) : []),
      ]) {
        try {
          await step();
        } catch (error) {
          this.#d.log.warn(
            { err: errorMessage(error), step: name },
            "market: a pass failed; the next one tries again",
          );
        }
      }
    });
  }

  // ---- the lottery's pass -------------------------------------------------------------------

  async #lotteryPass(signal?: AbortSignal): Promise<void> {
    const store = this.#d.store;
    const now = this.#now();
    // A purchase that stopped between its row and its charge: paid if the charge stands.
    for (const t of store.staleTickets(now - STALE_MS)) await this.#settleTicket(t);
    if (!this.lotteryRunning()) {
      // Turned off: the weeks not drawn give every ticket back.
      for (const w of store.weeksIn(["open"])) {
        store.setWeek(w.week, ["open"], { status: "refunding" });
      }
    }
    for (const w of store.weeksIn(["open", "drawing", "refunding"])) {
      if (signal?.aborted) return;
      const due = Date.parse(w.draw_at) <= now || this.#early.has(w.week);
      if (w.status === "open" && !due) continue;
      await this.#draw(w);
    }
    for (const w of store.weeksIn(["drawn", "refunded"])) {
      if (w.announced_at === null) await this.#announceDraw(w);
    }
    if (this.lotteryRunning()) await this.#weekNotice(now);
  }

  /**
   * A purchase left `pending`: paid when its charge stands, else forgotten. When its week was
   * already settled without it (drawn, or being refunded), it was in no draw: its coins go back.
   */
  async #settleTicket(t: Ticket): Promise<void> {
    const wallet = this.#wallet();
    if (wallet === null) throw new Unsettled("no wallet");
    if (!(await wallet.charged(t.account, MARKET_REASONS.lotteryTicket, t.id))) {
      this.#d.store.dropTicket(t.id);
      return;
    }
    if ((this.#d.store.week(t.week)?.status ?? "open") === "open") {
      this.#d.store.setTicket(t.id, "paid", this.#now());
      return;
    }
    await wallet.refund(t.account, MARKET_REASONS.lotteryTicket, t.id);
    this.#d.store.setTicket(t.id, "refunded", this.#now());
  }

  async #draw(w: LotteryWeek): Promise<void> {
    const c = this.#c();
    const store = this.#d.store;
    const wallet = this.#wallet();
    if (wallet === null) throw new Unsettled("no wallet");
    const now = this.#now();
    if (w.status === "open") {
      for (const t of store.tickets(w.week, ["pending"])) await this.#settleTicket(t);
      const paid = store.tickets(w.week);
      const tickets = paid.reduce((n, t) => n + t.count, 0);
      const pot = paid.reduce((n, t) => n + t.amount, 0);
      const buyers = new Set(paid.map((t) => t.person)).size;
      if (buyers < c.lottery_min_buyers || !this.lotteryRunning()) {
        store.setWeek(w.week, ["open"], { status: "refunding", tickets, buyers, pot });
      } else {
        const pick = (this.#d.randomInt ?? randomInt)(tickets);
        let left = pick;
        let winner = paid[0] as Ticket;
        for (const t of paid) {
          if (left < t.count) {
            winner = t;
            break;
          }
          left -= t.count;
        }
        const prize = Math.floor(pot * c.lottery_prize_share);
        store.setWeek(w.week, ["open"], {
          status: "drawing",
          tickets,
          buyers,
          pot,
          prize,
          burned: pot - prize,
          pick,
          winner_person: winner.person,
          winner_platform: winner.account.platform,
          winner_account_id: winner.account.id,
          winner_name: winner.name,
          winner_tickets: paid
            .filter((t) => t.person === winner.person)
            .reduce((n, t) => n + t.count, 0),
        });
      }
      this.#early.delete(w.week);
      w = store.week(w.week) as LotteryWeek;
    }
    if (w.status === "refunding") {
      // A purchase that stopped half way (turned off before it was settled) goes back too.
      for (const t of store.tickets(w.week, ["pending"])) await this.#settleTicket(t);
      for (const t of store.tickets(w.week)) {
        await wallet.refund(t.account, MARKET_REASONS.lotteryTicket, t.id);
        store.setTicket(t.id, "refunded", now);
      }
      store.finishWeek(
        w.week,
        "refunding",
        { status: "refunded", drawn_at: toTimestamp(now) },
        {
          week: w.week,
          tickets: w.tickets,
          buyers: w.buyers,
          pot: w.pot,
          prize: 0,
          burned: 0,
          winner: null,
          refunded: true,
        },
      );
      return;
    }
    if (w.status === "drawing" && w.winner !== null) {
      if (
        w.prize > 0 &&
        !(await wallet.pay(w.winner.account, w.prize, `lottery:${w.week}`, `week:${w.week}`))
      ) {
        throw new Unsettled("the prize was not paid");
      }
      store.finishWeek(
        w.week,
        "drawing",
        { status: "drawn", drawn_at: toTimestamp(now), paid_at: toTimestamp(now) },
        {
          week: w.week,
          tickets: w.tickets,
          buyers: w.buyers,
          pot: w.pot,
          prize: w.prize,
          burned: w.burned,
          winner: w.winner.person,
          refunded: false,
        },
      );
    }
  }

  /** The draw's notice in the channel and her note, once. */
  async #announceDraw(w: LotteryWeek): Promise<void> {
    const channel = this.#c().lottery_channel;
    if (channel !== "") {
      const currency = this.#currency();
      const picture = await drawPicture(
        this.#d.pictures?.(),
        "lottery",
        drawPictureData(w, this.#c(), currency),
      );
      await this.#postNotice(channel, lotteryResultNotice(w, this.#c(), currency), picture);
    }
    this.#d.tell(
      lotteryNote(w, this.#currency()),
      `market:lottery:${w.week}`,
      w.winner?.person ?? null,
    );
    this.#d.store.setWeek(w.week, [w.status], { announced_at: toTimestamp(this.#now()) });
  }

  /** The week's notice, once a week, when there is a channel. */
  async #weekNotice(now: number): Promise<void> {
    const channel = this.#c().lottery_channel;
    if (channel === "") return;
    const { week, drawAt } = this.#lotteryWeek(now);
    const row = this.#d.store.ensureWeek(week, drawAt);
    if (row.status !== "open" || row.notice_at !== null) return;
    // Marked first: a notice that failed is not posted again and again.
    this.#d.store.setWeek(week, ["open"], { notice_at: toTimestamp(now) });
    const view = await this.lotteryViewUnlocked();
    const id = await this.#postNotice(
      channel,
      lotteryNotice(view, this.#c(), this.#d.site?.() ?? null),
      await this.lotteryPicture(view),
    );
    if (id !== null) this.#d.store.setWeek(week, ["open"], { notice_message: id });
  }

  /** `lotteryView(null)` for the pass (it already runs in turn). */
  lotteryViewUnlocked(): Promise<LotteryView> {
    return this.lotteryView(null);
  }
}
