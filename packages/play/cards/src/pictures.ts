// The picture cards (`CardService` keeps the older ones): drawing a copy for fish coins, the
// collection, exchanging spare copies, the pictures the owner approves, and having a five-star
// picture drawn.
//
// A draw costs `draw_price`, at most `draw_daily_cap` a day (her local day; 0: no limit). One person's draws run
// one at a time: the coins are taken through the wallet port, keyed by the copy's serial, which is
// kept under the request's key before that (`cards_pending`); then the store draws and writes the
// copy in one transaction. When nothing can be written the coins go back, and what a stop left in
// between is settled later (`settlePending`). A five-star copy is written at once without its
// picture: she thinks of one for its person (`PictureArtistKey`), the drawing service draws it
// (`drawNext`), and a failure is tried again later, for as long as it takes.
//
// A moment she offers to draw in a chat (`moments.ts`) is paid for the same way and drawn before
// any five-star picture; after `MOMENT_TRIES` failures its coins go back instead.

import { errorMessage, getLogger } from "@miyoria/runtime/kernel";
import {
  type AccountRef,
  type Clock,
  type ContextKey,
  DEFAULT_CURRENCY,
  newId,
  type PersonId,
  type Timestamp,
  toTimestamp,
} from "@miyoria/types";
import { type CardsConfig, starRules } from "./config.js";
import type { Random } from "./draw.js";
import { type Moment, type MomentRefusal, rolled } from "./moments.js";
import { OwnDrawings } from "./own-drawings.js";
import { type Draw, paint, RETRY_MIN_MS, retryWait } from "./paint.js";
import type { PictureArtist, PictureIdea } from "./picture-artist.js";
import { drawsLeft, NO_LUCK, type StarOdds, starChances, starOdds } from "./picture-draw.js";
import type { InboxProblem, PictureFiles, PictureImage } from "./picture-files.js";
import {
  type DrawingCopy,
  EXCHANGE_COPIES,
  type Picture,
  type PictureCopy,
  PictureDrawError,
  type PicturePatch,
  type PictureState,
  type WaitingCopy,
} from "./picture-store.js";
import { newSerial } from "./serial.js";
import { dayStart } from "./service.js";
import { type CardStore, issueKey, type PendingCard } from "./store.js";
import { Turns } from "./turns.js";
import { CARD_REASONS, type CardPayer, type CardWallet } from "./wallet.js";

const log = getLogger("cards");

/** Failed tries to draw a moment after which its coins go back. */
export const MOMENT_TRIES = 6;

/** How many cards a draw of several gives. */
export const SEVERAL = 10;

const DAY_MS = 86_400_000;

/** How old a kept serial must be before it is settled: a try still going is not raced. */
export const SETTLE_GRACE_MS = 2 * 60_000;

/** What a member reads when a draw or an exchange is refused. */
const TEXTS = {
  paused: "抽卡暫停中,之後會再開",
  closed: "現在還沒有圖可以抽",
  daily_cap: "今天抽完了,明天再來",
  no_wallet: "錢包現在不能用",
  too_few: `要有 ${EXCHANGE_COPIES + 1} 張一樣的才能換,會留一張給你`,
  owned: "這張你已經有了",
  not_offered: "這張不能換",
  gone: "這張已經不在了",
  expired: "來不及了,那一刻過去了",
  refunded: "這張沒畫成,錢已經退給你了",
} as const;

/** A sentence for the person goes with every refusal. */
export type DrawRefusal = {
  ok: false;
  reason: // The owner switched drawing off (`drawing`).
    | "paused"
    | "closed"
    | "daily_cap"
    | "insufficient"
    | "capped"
    | "refused"
    | "no_wallet"
    // Of a moment: not theirs or not there, over, or already given back.
    | "gone"
    | "expired"
    | "refunded";
  message: string;
};
export type DrawResult =
  | { ok: true; copy: PictureCopy; charged: number; balance: number | null }
  | DrawRefusal;
export type SeveralResult =
  | { ok: true; copies: PictureCopy[]; charged: number; balance: number | null }
  | DrawRefusal;
export type ExchangeResult =
  | { ok: true; copy: PictureCopy }
  | { ok: false; reason: "too_few" | "owned" | "not_offered"; message: string };

/** A picture somebody has. */
export interface OwnedPicture {
  picture: Picture;
  /** How many copies of it they have. */
  count: number;
  /** When they got the newest one. */
  last_at: Timestamp;
}

/** A copy whose picture is not there yet. */
export interface DrawingNow extends WaitingCopy {
  /** When she began this try (since this process started); `null`: she has not. */
  started_at: Timestamp | null;
  /** It takes longer than a drawing does: a try failed, or drawing fails now. */
  late: boolean;
}

/** What one person's page of the pictures says. */
export interface PictureCollection {
  /** Whether anything can be drawn: there is an approved three-star picture. */
  open: boolean;
  /** Drawing is switched off for a while; what was paid before waits. */
  paused: boolean;
  price: number;
  /** `null`: no limit. */
  per_day: number | null;
  /** Draws left today; `null`: no limit. */
  left: number | null;
  /** The draws until four stars or more are certain; `null`: no four-star picture can come now. */
  to4: number | null;
  to5: number;
  /** Newest first. */
  pictures: OwnedPicture[];
  /** Copies she is still drawing (five stars, or a moment), newest first. */
  drawing: DrawingNow[];
  /** Five-star copies that have their picture and that they have not looked at, oldest first. */
  ready: PictureCopy[];
  /** The newest picture of the pool, theirs or not: what the page shows of what can be drawn. */
  featured: Picture | null;
  /** Every approved picture of the pool, theirs or not, by stars and number. */
  slots: { picture: Picture; owned: boolean }[];
}

export interface PictureOdds {
  open: boolean;
  price: number;
  per_day: number | null;
  /** One draw without a guarantee. */
  stars: StarOdds[];
  /** Within `within` draws one is like this; `null`: no four-star picture can come now. */
  guarantee4: { within: number; stars: StarOdds[] } | null;
  guarantee5: { within: number };
}

/** What one pass of `settlePending` did. */
export interface SettleResult {
  /** Kept serials whose copy was written after all: the row went. */
  cleared: number;
  /** Kept serials with no copy: what was charged under them went back, and the row went. */
  refunded: number;
  /** Kept serials left for a later pass: too young, or the wallet or the account not there. */
  waiting: number;
}

export interface PictureServiceOptions {
  config: CardsConfig;
  clock: Clock;
  files: PictureFiles;
  /** The wallet, looked up at each use (the economy may restart); `null`: none now. */
  wallet: () => CardWallet | null;
  /** An account of `person` a refund can be paid back through; `null`: none now. */
  account: (person: PersonId) => Promise<AccountRef | null>;
  /** Who thinks of a picture, looked up at each use; `null`: nobody now. */
  artist: () => PictureArtist | null;
  draw: Draw;
  /** The coins' name. */
  currency?: string;
  /** Told of every card drawn, and of a five-star one or a moment once it has its picture. */
  onDrawn?: (copy: PictureCopy) => void;
  onReady?: (copy: PictureCopy) => void;
  random?: Random;
  newSerial?: () => string;
}

export class PictureService {
  readonly #cards: CardStore;
  readonly #o: PictureServiceOptions;
  readonly #random: Random;
  readonly #serial: () => string;
  readonly #turns = new Turns();
  readonly #own: OwnDrawings;
  #importing: Promise<unknown> = Promise.resolve();
  /** What is being drawn now. */
  #at: { serial: string; since: Timestamp } | null = null;
  /** The last drawing failed: until when the service is left alone (epoch ms). */
  #failed: number | null = null;

  constructor(cards: CardStore, options: PictureServiceOptions) {
    this.#cards = cards;
    this.#o = options;
    this.#random = options.random ?? Math.random;
    this.#serial = options.newSerial ?? newSerial;
    this.#own = new OwnDrawings(cards.pictures, options);
    cards.pictures.onRemoved = (files) => {
      for (const file of files) {
        options.files.remove(file).catch((error: unknown) => {
          log.warn({ file, err: errorMessage(error) }, "cards: cannot delete a picture's file");
        });
      }
    };
  }

  get #pictures() {
    return this.#cards.pictures;
  }

  // ---- what there is --------------------------------------------------------------------------

  /** Draws a day; `null`: no limit. */
  get #cap(): number | null {
    return this.#o.config.draw_daily_cap || null;
  }

  /** The draws `person` has left today; `null`: no limit. */
  left(person: PersonId): number | null {
    const cap = this.#cap;
    return cap && Math.max(cap - this.#pictures.drawnSince(person, this.#today()), 0);
  }

  #today(): number {
    return dayStart(this.#o.clock.now(), this.#o.config.utc_offset_minutes);
  }

  /** The page of `person`; `null`: someone who has nothing yet. */
  view(person: PersonId | null): PictureCollection {
    const { config } = this.#o;
    const pool = this.#pictures.pool("approved");
    const copies = person === null ? [] : this.#pictures.copies(person);
    const luck = person === null ? NO_LUCK : this.#pictures.luck(person);
    const owned = new Map<string, OwnedPicture>();
    for (const { picture, created_at } of copies) {
      if (picture === null) continue;
      const has = owned.get(picture.id);
      if (has) has.count += 1;
      else owned.set(picture.id, { picture, count: 1, last_at: created_at });
    }
    return {
      open: pool.some((p) => p.stars === 3),
      paused: !config.drawing,
      price: config.draw_price,
      per_day: this.#cap,
      left: person === null ? this.#cap : this.left(person),
      to4: pool.some((p) => p.stars === 4) ? drawsLeft(config.guarantee4, luck.since4) : null,
      to5: drawsLeft(config.guarantee5, luck.since5),
      pictures: [...owned.values()],
      drawing: person === null ? [] : this.#drawing(person),
      ready: person === null ? [] : this.#pictures.unopened(person),
      featured: this.#pictures.newest(),
      slots: pool.map((picture) => ({ picture, owned: owned.has(picture.id) })),
    };
  }

  #drawing(person: PersonId): DrawingNow[] {
    return this.#pictures.waitingOf(person, this.#o.clock.now()).map((w) => ({
      ...w,
      started_at: this.#at?.serial === w.copy.serial ? this.#at.since : null,
      late: this.#failed !== null || w.attempts > 0,
    }));
  }

  /** The newest picture of the pool; `null`: none can be drawn. */
  featured(): Picture | null {
    return this.#pictures.newest();
  }

  /** `person` looked at the picture she drew for them as `serial`. */
  open(person: PersonId, serial: string): void {
    this.#pictures.open(person, serial, this.#o.clock.now());
  }

  /** Those of `copies` (all of `person`) whose picture they did not have before, by serial. */
  firsts(person: PersonId, copies: readonly PictureCopy[]): Set<string> {
    const first = new Map<string, string>();
    // Newest first, so the oldest of each picture is written last.
    for (const { serial, picture } of this.#pictures.copies(person)) {
      if (picture !== null) first.set(picture.id, serial);
    }
    const isFirst = (c: PictureCopy) => c.picture === null || first.get(c.picture.id) === c.serial;
    return new Set(copies.filter(isFirst).map((c) => c.serial));
  }

  /** The copies of `person`, newest first. */
  copies(person: PersonId): PictureCopy[] {
    return this.#pictures.copies(person);
  }

  /** The odds a draw has now. */
  odds(): PictureOdds {
    const { config } = this.#o;
    const rules = starRules(config);
    const pool = this.#pictures.pool("approved");
    const has4 = pool.some((p) => p.stars === 4);
    const { guarantee4, guarantee5 } = rules;
    const plain = { since4: Number.NEGATIVE_INFINITY, since5: Number.NEGATIVE_INFINITY };
    return {
      open: pool.some((p) => p.stars === 3),
      price: config.draw_price,
      per_day: this.#cap,
      stars: starOdds(starChances(rules, has4, plain)),
      guarantee4: has4
        ? {
            within: guarantee4,
            stars: starOdds(starChances(rules, has4, { ...plain, since4: guarantee4 })),
          }
        : null,
      guarantee5: { within: guarantee5 },
    };
  }

  picture(id: string): Picture | null {
    return this.#pictures.picture(id);
  }

  /**
   * Whether `person` may see picture `id`: they have it, or could exchange spare copies for it now.
   */
  maySee(person: PersonId, id: string): boolean {
    const view = this.view(person);
    if (view.pictures.some((p) => p.picture.id === id)) return true;
    const offered = view.slots.some((s) => s.picture.id === id && s.picture.stars === 3);
    return offered && view.pictures.some((p) => canExchange(p));
  }

  /** The pool's pictures of the things named `prefix…` (`journey:`), those not approved too. */
  about(prefix: string): Picture[] {
    return this.#pictures.about(prefix);
  }

  /** The file of `picture`; `null` when it is gone. */
  image(picture: Picture): Promise<PictureImage | null> {
    return this.#o.files.read(picture.file);
  }

  // ---- drawing a card -------------------------------------------------------------------------

  /**
   * Draws one copy for `payer`. `key` is the request's: asked again with it, a restart in between
   * too, the answer is the copy the first try drew and nothing more is charged. `place`: where it
   * was asked for.
   */
  draw(payer: CardPayer, key: string, place: ContextKey | null = null): Promise<DrawResult> {
    return this.#turns.run(payer.person, () => this.#draw(payer, key, place));
  }

  async #draw(payer: CardPayer, key: string, place: ContextKey | null): Promise<DrawResult> {
    const { config, clock } = this.#o;
    const { person } = payer;
    const price = config.draw_price;
    const again = this.#pictures.byKey(person, key);
    if (again !== null) return { ok: true, copy: again, charged: 0, balance: null };
    if (!config.drawing) return this.#refused("paused");
    if (this.left(person) === 0) return this.#refused("daily_cap");
    if (!this.#pictures.pool("approved").some((p) => p.stars === 3)) return this.#refused("closed");
    const order = { kept: issueKey.picture(key), price, reason: CARD_REASONS.picture };
    const paid = await this.#paid(payer, order, (serial) =>
      this.#pictures.draw({ ...this.#order(person, key, price, place), serial, now: clock.now() }),
    );
    if (!paid.ok) return paid;
    const { written: copy, charged, balance } = paid;
    this.#tell(this.#o.onDrawn, copy);
    return { ok: true, copy, charged, balance };
  }

  #order(person: PersonId, key: string, price: number, place: ContextKey | null) {
    return {
      person,
      key,
      price,
      place,
      rules: starRules(this.#o.config),
      random: this.#random,
      cap: { max: this.#cap, since: this.#today() },
    };
  }

  /**
   * Draws `SEVERAL` copies at once for `payer`: one charge of as many times the price, by the same
   * odds and guarantees in order, and all of them or none. `key` is as in `draw`.
   */
  drawSeveral(
    payer: CardPayer,
    key: string,
    place: ContextKey | null = null,
  ): Promise<SeveralResult> {
    return this.#turns.run(payer.person, () => this.#drawSeveral(payer, key, place));
  }

  async #drawSeveral(
    payer: CardPayer,
    key: string,
    place: ContextKey | null,
  ): Promise<SeveralResult> {
    const { config, clock } = this.#o;
    const { person } = payer;
    const price = config.draw_price;
    const again = this.#pictures.byKeys(person, key, SEVERAL);
    if (again.length > 0) return { ok: true, copies: again, charged: 0, balance: null };
    if (!config.drawing) return this.#refused("paused");
    const left = this.left(person);
    if (left !== null && left < SEVERAL) {
      return this.#refused("daily_cap", left === 0 ? undefined : `今天只剩 ${left} 張可以抽`);
    }
    if (!this.#pictures.pool("approved").some((p) => p.stars === 3)) return this.#refused("closed");
    const order = {
      kept: issueKey.pictures(key),
      price: price * SEVERAL,
      reason: CARD_REASONS.picture,
    };
    // Charged under the first copy's serial, so that copy says the charge was used.
    const paid = await this.#paid(payer, order, (serial) =>
      this.#pictures.drawSeveral({ ...this.#order(person, key, price, place), now: clock.now() }, [
        serial,
        ...Array.from({ length: SEVERAL - 1 }, () => this.#serial()),
      ]),
    );
    if (!paid.ok) return paid;
    const { written: copies, charged, balance } = paid;
    for (const copy of copies) this.#tell(this.#o.onDrawn, copy);
    return { ok: true, copies, charged, balance };
  }

  /**
   * Charges `payer` for what `write` writes (one copy or several), in the person's turn: the coins
   * go back when it cannot. The serial is kept under `kept` before the charge, so a retry after a restart
   * is the same order and the same charge.
   */
  async #paid<T>(
    payer: CardPayer,
    { kept, price, reason }: { kept: string; price: number; reason: string },
    write: (serial: string) => T,
  ): Promise<{ ok: true; written: T; charged: number; balance: number | null } | DrawRefusal> {
    const { person } = payer;
    const serial = this.#cards.reserve(person, kept, this.#serial(), this.#o.clock.now());
    const unkeep = () => this.#cards.unreserve(person, kept, serial);
    const wallet = this.#o.wallet();
    let balance: number | null = null;
    if (price > 0) {
      if (wallet === null) {
        unkeep();
        return this.#refused("no_wallet");
      }
      const charge = await wallet.spend(payer, price, reason, serial);
      if (!charge.ok) {
        unkeep();
        if (charge.reason === "insufficient") return this.#refused("insufficient");
        return this.#refused(charge.reason, charge.message);
      }
      balance = charge.balance;
    }
    try {
      return { ok: true, written: write(serial), charged: price, balance };
    } catch (error) {
      if (price > 0 && wallet !== null) await this.#giveBack(payer, wallet, serial, unkeep);
      else unkeep();
      if (error instanceof PictureDrawError) return this.#refused(error.reason);
      throw error;
    }
  }

  #refused(reason: DrawRefusal["reason"], message?: string): DrawRefusal {
    const said =
      reason === "insufficient"
        ? `${this.#o.currency ?? DEFAULT_CURRENCY}不夠`
        : reason === "refused" || reason === "capped"
          ? ""
          : TEXTS[reason];
    return { ok: false, reason, message: message ?? said };
  }

  /**
   * Gives back what was charged for `serial` and forgets it, so a retry is a new order. When the
   * refund fails the serial stays kept and `settlePending` gives the coins back later.
   */
  async #giveBack(
    payer: CardPayer,
    wallet: CardWallet,
    serial: string,
    unkeep: () => void,
  ): Promise<void> {
    try {
      await wallet.refund(payer, serial, CARD_REASONS.refund);
      unkeep();
    } catch (error) {
      log.error(
        { person: payer.person, serial, err: errorMessage(error) },
        "cards: a card was not written and its coins could not be given back",
      );
    }
  }

  #tell(told: ((copy: PictureCopy) => void) | undefined, copy: PictureCopy): void {
    try {
      told?.(copy);
    } catch (error) {
      log.warn({ serial: copy.serial, err: errorMessage(error) }, "cards: cannot tell of a card");
    }
  }

  /**
   * Settles every serial kept for a paid card (`cards_pending`) older than `graceMs`: a try that
   * was charged and then stopped and that nobody retried with the same key. When the card was
   * written after all the row just goes; otherwise what was charged under the serial goes back
   * through the wallet (keyed by the charge, so never twice) and then the row goes. Each row is
   * settled in its person's turn; one whose wallet or account is not there now stays for a later
   * pass. Safe to run again at any time.
   */
  async settlePending(graceMs = SETTLE_GRACE_MS): Promise<SettleResult> {
    const result: SettleResult = { cleared: 0, refunded: 0, waiting: 0 };
    const before = this.#o.clock.now() - graceMs;
    for (const row of this.#cards.pending()) {
      if (Date.parse(row.created_at) > before) {
        result.waiting += 1;
        continue;
      }
      const done = await this.#turns.run(row.person, () => this.#settle(row));
      if (done !== "gone") result[done] += 1;
    }
    return result;
  }

  async #settle(row: PendingCard): Promise<"cleared" | "refunded" | "waiting" | "gone"> {
    const { person, key, serial } = row;
    // Settled meanwhile, or written by a retry in this turn's queue.
    if (this.#cards.pendingOf(person, key)?.serial !== serial) return "gone";
    if (this.#pictures.copy(serial) !== null || this.#cards.card(serial) !== null) {
      this.#cards.unreserve(person, key, serial);
      return "cleared";
    }
    const wallet = this.#o.wallet();
    const account = wallet === null ? null : await this.#o.account(person);
    if (wallet === null || account === null) return "waiting";
    try {
      const coins = await wallet.refund({ person, account }, serial, CARD_REASONS.refund);
      this.#cards.unreserve(person, key, serial);
      log.info(
        { person, serial, coins },
        "cards: a card was charged and never written; what was charged went back",
      );
      return "refunded";
    } catch (error) {
      log.warn(
        { person, serial, err: errorMessage(error) },
        "cards: cannot give back a card that was never written; the next pass tries again",
      );
      return "waiting";
    }
  }

  /** Exchanges three spare copies of `picture` for one of `want` (`PictureStore.exchange`). */
  exchange(person: PersonId, picture: string, want: string): Promise<ExchangeResult> {
    return this.#turns.run(person, async (): Promise<ExchangeResult> => {
      const now = this.#o.clock.now();
      const done = this.#pictures.exchange(person, picture, want, this.#serial(), now);
      return typeof done === "string"
        ? { ok: false, reason: done, message: TEXTS[done] }
        : { ok: true, copy: done };
    });
  }

  // ---- moments of a chat ----------------------------------------------------------------------

  /** Whether she may offer `person` to draw a moment now; the same all day, but for the limits. */
  mayOffer(person: PersonId): boolean {
    return this.#momentRefusal(person) === null;
  }

  #momentRefusal(person: PersonId): MomentRefusal | null {
    const { config, clock } = this.#o;
    const now = clock.now();
    if (!config.drawing) return "paused";
    if (config.moment_per_day === 0) return "off";
    if (rolled(`moment:${person}:${this.#today()}`) >= config.moment_chance) return "not_today";
    const last = this.#cards.moments.latest(person, now);
    if (last !== null) {
      const next = Date.parse(last.offered_at) + config.moment_person_days * DAY_MS;
      if (last.state === "offered" || next > now) return "recent";
    }
    return this.#cards.moments.offeredSince(this.#today()) >= config.moment_per_day
      ? "day_full"
      : null;
  }

  /** Offers `person` to draw `idea`, a moment in `place`, for `moment_minutes`. */
  offerMoment(asked: {
    person: PersonId;
    place: ContextKey;
    idea: PictureIdea;
  }): { ok: true; moment: Moment } | { ok: false; reason: MomentRefusal } {
    const { config, clock } = this.#o;
    const reason = this.#momentRefusal(asked.person);
    if (reason !== null) return { ok: false, reason };
    const now = clock.now();
    const moment = this.#cards.moments.offer({
      ...asked,
      id: newId(),
      price: config.moment_price,
      now,
      until: now + config.moment_minutes * 60_000,
    });
    return { ok: true, moment };
  }

  /** Moment `id` if it was offered to `person`. */
  moment(person: PersonId, id: string): Moment | null {
    const moment = this.#cards.moments.get(id, this.#o.clock.now());
    return moment?.person === person ? moment : null;
  }

  /** The newest moment offered to `person`, whatever became of it. */
  latestMoment(person: PersonId): Moment | null {
    return this.#cards.moments.latest(person, this.#o.clock.now());
  }

  /**
   * `payer` takes the moment she offered them: it is paid for and she draws it next. Asked again,
   * the answer is the same copy and nothing more is charged.
   */
  buyMoment(payer: CardPayer, id: string): Promise<DrawResult> {
    return this.#turns.run(payer.person, async (): Promise<DrawResult> => {
      const moment = this.moment(payer.person, id);
      if (moment === null) return this.#refused("gone");
      const { state, copy, price } = moment;
      if (copy !== null) return { ok: true, copy, charged: 0, balance: null };
      if (state !== "offered") return this.#refused(state === "expired" ? "expired" : "refunded");
      if (!this.#o.config.drawing) return this.#refused("paused");
      const order = { kept: issueKey.moment(id), price, reason: CARD_REASONS.moment };
      const paid = await this.#paid(payer, order, (serial) => {
        const bought = this.#cards.moments.buy(id, serial, this.#o.clock.now());
        // Its person was forgotten while it was paid.
        if (bought === null) throw new PictureDrawError("gone");
        return bought;
      });
      if (!paid.ok) return paid;
      return { ok: true, copy: paid.written, charged: paid.charged, balance: paid.balance };
    });
  }

  // ---- the pictures ---------------------------------------------------------------------------

  /** The pictures of the pool, for the owner. */
  list(state?: PictureState): Picture[] {
    return this.#pictures.pool(state);
  }

  /**
   * Changes a picture of the pool: `null` when there is none, `no_date` when it would be an
   * approved four-star picture of no day (four stars are things that happened).
   */
  update(id: string, patch: PicturePatch): Picture | "no_date" | null {
    const before = this.picture(id);
    if (before === null) return null;
    const after = { ...before, ...patch };
    if (after.state === "approved" && after.stars === 4 && after.happened_at === null) {
      return "no_date";
    }
    return this.#pictures.update(id, patch);
  }

  /** Brings in what lies in the inbox, to be looked at; what is wrong stays there. */
  import(): Promise<{ imported: Picture[]; problems: InboxProblem[] }> {
    const run = this.#importing.then(() => this.#import());
    this.#importing = run.catch(() => undefined);
    return run;
  }

  async #import(): Promise<{ imported: Picture[]; problems: InboxProblem[] }> {
    const { files, clock } = this.#o;
    const { pictures, problems } = await files.inbox();
    const imported: Picture[] = [];
    for (const found of pictures) {
      const { about } = found;
      const id = newId();
      try {
        await files.bring(found, id, (file) => {
          const picture = {
            id,
            file,
            person: null,
            stars: about.stars,
            title: about.title,
            kind: about.kind,
            happened_at: about.happened_at ?? null,
            face_x: about.face_x ?? 0.5,
            face_y: about.face_y ?? 0.35,
            state: "review" as const,
            form: about.form ?? {},
          };
          imported.push(this.#pictures.add(picture, clock.now()));
        });
      } catch (error) {
        problems.push({ file: found.image, problem: errorMessage(error) });
      }
    }
    return { imported, problems };
  }

  /** Deletes the files of own pictures whose person was forgotten while nothing listened. */
  sweep(): Promise<number> {
    return this.#o.files.sweepOwn(this.#pictures.ownFiles());
  }

  // ---- pictures drawn now -----------------------------------------------------------------------------

  /**
   * Has the next waiting picture thought of and drawn, a moment before a five-star one. Whether
   * there was one to try; a failure waits longer each time, and a moment that failed too often is
   * given back. After a failure none is tried for `RETRY_MIN_MS`: with the service away, a long
   * line would knock once for each. One at a time: the module's loop calls it.
   */
  async drawNext(signal: AbortSignal): Promise<boolean> {
    const { clock, files, config } = this.#o;
    if (!config.drawing) return false;
    const copy = this.#pictures.nextDrawing(clock.now());
    if (copy === null) return false;
    const { serial, person, stars, attempts } = copy;
    if (stars === 0 && attempts >= MOMENT_TRIES) {
      await this.#turns.run(person, () => this.#giveMomentBack(copy));
      return true;
    }
    if (this.#failed !== null && clock.now() < this.#failed) return false;
    let { idea } = copy;
    this.#at = { serial, since: toTimestamp(clock.now()) };
    try {
      if (idea === null) {
        const artist = this.#o.artist();
        if (artist === null) return false;
        idea = await artist.think({ person, signal });
        // Kept, so that a drawing that fails does not ask her again.
        if (!this.#pictures.setIdea(serial, idea)) return true;
      }
      const { image, form } = await paint(this.#o.draw, idea.form, signal);
      this.#failed = null;
      const id = newId();
      const file = await files.save(id, image, true);
      let done: PictureCopy | null = null;
      try {
        const { title, kind } = idea;
        done = this.#pictures.fill(serial, { id, file, title, kind, form }, clock.now());
      } finally {
        // Its person was forgotten meanwhile, or it could not be written.
        if (done === null) await files.remove(file);
      }
      if (done !== null) this.#tell(this.#o.onReady, done);
    } catch (error) {
      if (signal.aborted) return false;
      this.#failed = clock.now() + RETRY_MIN_MS;
      const last = stars === 0 && attempts + 1 >= MOMENT_TRIES;
      const wait = last ? 0 : retryWait(attempts);
      this.#pictures.drawingFailed(serial, errorMessage(error), clock.now() + wait);
      log.warn(
        { serial, err: errorMessage(error), retry_mins: wait / 60_000 },
        last
          ? "cards: a moment could not be drawn; its coins go back"
          : "cards: a picture could not be drawn; it is tried again",
      );
    } finally {
      this.#at = null;
    }
    return true;
  }

  /** Gives the coins of a moment back; when that cannot be done now, it is tried again later. */
  async #giveMomentBack({ serial, person, price, attempts }: DrawingCopy): Promise<void> {
    try {
      if (price > 0) {
        const wallet = this.#o.wallet();
        const account = wallet === null ? null : await this.#o.account(person);
        if (wallet === null || account === null) throw new Error("the wallet is not there now");
        await wallet.refund({ person, account }, serial, CARD_REASONS.refund);
      }
      this.#cards.moments.refunded(serial);
      log.info({ person, serial }, "cards: a moment was given back");
    } catch (error) {
      const next = this.#o.clock.now() + retryWait(attempts - MOMENT_TRIES);
      this.#pictures.drawingFailed(serial, errorMessage(error), next);
      log.warn({ person, serial, err: errorMessage(error) }, "cards: cannot give a moment back");
    }
  }

  /** Draws a picture of her own day for the pool when it is time (`OwnDrawings`). */
  async drawOwn(signal: AbortSignal): Promise<boolean> {
    if (!this.#o.config.drawing) return false;
    return this.#own.next(signal);
  }
}

/** Whether spare copies of `owned` can be exchanged. */
export function canExchange({ picture, count }: OwnedPicture): boolean {
  return picture.stars === 3 && count > EXCHANGE_COPIES;
}
