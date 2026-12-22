// The picture cards (`CardService` keeps the older ones): drawing a copy for fish coins, the
// collection, exchanging spare copies, the pictures the owner approves, and having a five-star
// picture drawn.
//
// A draw costs `draw_price`, at most `draw_daily_cap` a day (her local day). One person's draws run
// one at a time: the coins are taken through the wallet port, keyed by the copy's serial, which is
// kept under the request's key before that (`cards_pending`); then the store draws and writes the
// copy in one transaction. When nothing can be written the coins go back, and what a stop left in
// between is settled later (`settlePending`). A five-star copy is written at once without its
// picture: she thinks of one for its person (`PictureArtistKey`), the drawing service draws it
// (`drawNext`), and a failure is tried again later, for as long as it takes.

import { randomInt } from "node:crypto";
import { errorMessage, getLogger } from "@miyoria/runtime/kernel";
import {
  type AccountRef,
  type Clock,
  type ContextKey,
  DEFAULT_CURRENCY,
  newId,
  type PersonId,
  type Timestamp,
} from "@miyoria/types";
import { type CardsConfig, starRules } from "./config.js";
import type { Random } from "./draw.js";
import type { DrawJob } from "./draw-client.js";
import type { PictureArtist } from "./picture-artist.js";
import { drawsLeft, NO_LUCK, type StarOdds, starChances, starOdds } from "./picture-draw.js";
import type { InboxProblem, PictureFiles, PictureImage } from "./picture-files.js";
import { PICTURE_NEGATIVE, PICTURE_SIZE, picturePrompt } from "./picture-prompt.js";
import {
  EXCHANGE_COPIES,
  type Picture,
  type PictureCopy,
  PictureDrawError,
  type PicturePatch,
  type PictureState,
} from "./picture-store.js";
import { newSerial } from "./serial.js";
import { dayStart } from "./service.js";
import { type CardStore, issueKey, type PendingCard } from "./store.js";
import { Turns } from "./turns.js";
import { CARD_REASONS, type CardPayer, type CardWallet } from "./wallet.js";

const log = getLogger("cards");

/** The first wait after a failed drawing; it doubles up to `RETRY_MAX_MS`. */
export const RETRY_MIN_MS = 5 * 60_000;
export const RETRY_MAX_MS = 6 * 3_600_000;

/** How old a kept serial must be before it is settled: a try still going is not raced. */
export const SETTLE_GRACE_MS = 2 * 60_000;

/** What a member reads when a draw or an exchange is refused. */
const TEXTS = {
  closed: "現在還沒有圖可以抽",
  daily_cap: "今天抽完了,明天再來",
  no_wallet: "錢包現在不能用",
  too_few: `要有 ${EXCHANGE_COPIES + 1} 張一樣的才能換,會留一張給你`,
  owned: "這張你已經有了",
  not_offered: "這張不能換",
} as const;

/** A sentence for the person goes with every refusal. */
export type DrawRefusal = {
  ok: false;
  reason: "closed" | "daily_cap" | "insufficient" | "capped" | "refused" | "no_wallet";
  message: string;
};
export type DrawResult =
  | { ok: true; copy: PictureCopy; charged: number; balance: number | null }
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

/** What one person's page of the pictures says. */
export interface PictureCollection {
  /** Whether anything can be drawn: there is an approved three-star picture. */
  open: boolean;
  price: number;
  per_day: number;
  /** Draws left today. */
  left: number;
  /** The draws until four stars or more are certain; `null`: no four-star picture can come now. */
  to4: number | null;
  to5: number;
  /** Newest first. */
  pictures: OwnedPicture[];
  /** Five-star copies she is still drawing, newest first. */
  drawing: PictureCopy[];
  /** Every approved picture of the pool, theirs or not, by stars and number. */
  slots: { picture: Picture; owned: boolean }[];
}

export interface PictureOdds {
  open: boolean;
  price: number;
  per_day: number;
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
  /** Who thinks of a five-star picture, looked up at each use; `null`: nobody now. */
  artist: () => PictureArtist | null;
  /** Draws a picture (`DrawClient.draw`). */
  draw: (job: DrawJob, signal: AbortSignal) => Promise<Uint8Array>;
  /** The coins' name. */
  currency?: string;
  /** Told of every copy drawn, and of a five-star one once it has its picture. */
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
  #importing: Promise<unknown> = Promise.resolve();

  constructor(cards: CardStore, options: PictureServiceOptions) {
    this.#cards = cards;
    this.#o = options;
    this.#random = options.random ?? Math.random;
    this.#serial = options.newSerial ?? newSerial;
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

  /** The draws `person` has left today. */
  left(person: PersonId): number {
    const { config } = this.#o;
    return Math.max(config.draw_daily_cap - this.#pictures.drawnSince(person, this.#today()), 0);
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
      price: config.draw_price,
      per_day: config.draw_daily_cap,
      left: person === null ? config.draw_daily_cap : this.left(person),
      to4: pool.some((p) => p.stars === 4) ? drawsLeft(config.guarantee4, luck.since4) : null,
      to5: drawsLeft(config.guarantee5, luck.since5),
      pictures: [...owned.values()],
      drawing: copies.filter((c) => c.picture === null),
      slots: pool.map((picture) => ({ picture, owned: owned.has(picture.id) })),
    };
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
      per_day: config.draw_daily_cap,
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
    if (this.left(person) === 0) return this.#refused("daily_cap");
    if (!this.#pictures.pool("approved").some((p) => p.stars === 3)) return this.#refused("closed");
    // Kept before the charge: a retry after a restart is the same order and the same charge.
    const kept = issueKey.picture(key);
    const serial = this.#cards.reserve(person, kept, this.#serial(), clock.now());
    const unkeep = () => this.#cards.unreserve(person, kept, serial);
    const wallet = this.#o.wallet();
    let balance: number | null = null;
    if (price > 0) {
      if (wallet === null) {
        unkeep();
        return this.#refused("no_wallet");
      }
      const charge = await wallet.spend(payer, price, CARD_REASONS.picture, serial);
      if (!charge.ok) {
        unkeep();
        if (charge.reason === "insufficient") return this.#refused("insufficient");
        return this.#refused(charge.reason, charge.message);
      }
      balance = charge.balance;
    }
    let copy: PictureCopy;
    try {
      copy = this.#pictures.draw({
        person,
        key,
        serial,
        price,
        place,
        rules: starRules(config),
        random: this.#random,
        now: clock.now(),
        cap: { max: config.draw_daily_cap, since: this.#today() },
      });
    } catch (error) {
      if (price > 0 && wallet !== null) await this.#giveBack(payer, wallet, serial, unkeep);
      else unkeep();
      if (error instanceof PictureDrawError) return this.#refused(error.reason);
      throw error;
    }
    this.#tell(this.#o.onDrawn, copy);
    return { ok: true, copy, charged: price, balance };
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

  // ---- five stars -----------------------------------------------------------------------------

  /**
   * Has the oldest waiting five-star picture thought of and drawn. Whether there was one to try;
   * a failure waits longer each time. One at a time: the module's loop calls it.
   */
  async drawNext(signal: AbortSignal): Promise<boolean> {
    const { clock, files } = this.#o;
    const copy = this.#pictures.nextDrawing(clock.now());
    if (copy === null) return false;
    const { serial, person } = copy;
    let { idea } = copy;
    try {
      if (idea === null) {
        const artist = this.#o.artist();
        if (artist === null) return false;
        idea = await artist.think({ person, signal });
        // Kept, so that a drawing that fails does not ask her again.
        if (!this.#pictures.setIdea(serial, idea)) return true;
      }
      const { prompt, lora } = picturePrompt(idea.form);
      const seed = randomInt(2 ** 32);
      const image = await this.#o.draw(
        { prompt, negative: PICTURE_NEGATIVE, size: PICTURE_SIZE, seed, lora },
        signal,
      );
      const id = newId();
      const file = await files.writeOwn(id, image);
      let done: PictureCopy | null = null;
      try {
        const { title, kind, form } = idea;
        done = this.#pictures.fill(
          serial,
          { id, file, title, kind, form: { ...form, seed } },
          clock.now(),
        );
      } finally {
        // Its person was forgotten meanwhile, or it could not be written.
        if (done === null) await files.remove(file);
      }
      if (done !== null) this.#tell(this.#o.onReady, done);
    } catch (error) {
      if (signal.aborted) return false;
      const wait = Math.min(RETRY_MIN_MS * 2 ** Math.min(copy.attempts, 20), RETRY_MAX_MS);
      this.#pictures.drawingFailed(serial, errorMessage(error), clock.now() + wait);
      log.warn(
        { serial, err: errorMessage(error), retry_mins: wait / 60_000 },
        "cards: a five-star picture could not be drawn; it is tried again",
      );
    }
    return true;
  }
}

/** Whether spare copies of `owned` can be exchanged. */
export function canExchange({ picture, count }: OwnedPicture): boolean {
  return picture.stars === 3 && count > EXCHANGE_COPIES;
}
