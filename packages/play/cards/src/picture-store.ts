// The pictures, the copies people have and their luck (`cards_picture`, `cards_copy`,
// `cards_luck`), over the cards' database. A draw is one transaction: the day's cap again, the
// stars, the picture, the copy, the luck, the day's tally and its event. Paying is the service's
// (`pictures.ts`), before it; files are deleted only once the rows are gone for good.

import type { Db, EventStore } from "@miyoria/store";
import {
  type ContextKey,
  type JsonValue,
  type PersonId,
  type Timestamp,
  toTimestamp,
} from "@miyoria/types";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  max,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { pickOne, type Random } from "./draw.js";
import { pictureDrawnWrite, pictureReadyWrite } from "./events.js";
import type { CardPictureKind, PictureIdea } from "./picture-artist.js";
import {
  drawStars,
  type Luck,
  NO_LUCK,
  nextLuck,
  type StarRules,
  type Stars,
  starChances,
} from "./picture-draw.js";
import { PictureFormSchema } from "./picture-prompt.js";
import {
  type CardsCopyRow,
  type CardsPictureRow,
  cardsCopy,
  cardsLuck,
  cardsMoment,
  cardsPending,
  cardsPicture,
  cardsTally,
} from "./schema.js";

/** Copies of one picture an exchange takes; one more must be there to stay. */
export const EXCHANGE_COPIES = 3;

/** How long a tally row is kept: a local day starts at most a day back. */
export const TALLY_KEPT_MS = 2 * 86_400_000;
const TALLY = "picture";
/** What the pictures she draws herself are counted as, under no person. */
const OWN_TALLY = "own_drawing";
const NOBODY = "" as PersonId;

/** The stars of a picture or a copy; 0: a moment, which has none. */
export type PictureStars = Stars | 0;

export type PictureState = "review" | "approved" | "retired";

export interface Picture {
  id: string;
  stars: PictureStars;
  title: string;
  kind: CardPictureKind;
  /** `2026-12-20`; `null`: no particular day. */
  happened_at: string | null;
  /** Whose own picture it is; `null`: one of the pool. */
  person: PersonId | null;
  number: number;
  file: string;
  face_x: number;
  face_y: number;
  state: PictureState;
  form: JsonValue;
  created_at: Timestamp;
  /** What it is of, by its owner's name for it (`journey:pole`). */
  about: string | null;
}

/** A picture to add; its number and time are the store's. */
export type NewPicture = Omit<Picture, "number" | "created_at" | "about"> & {
  about?: string | null;
};

export interface PictureCopy {
  serial: string;
  person: PersonId;
  stars: PictureStars;
  /** `null` while it is being drawn. */
  picture: Picture | null;
  price: number;
  /** Where it was drawn. */
  place: ContextKey | null;
  created_at: Timestamp;
}

/** A copy of a moment or with five stars whose picture is still to be drawn. */
export interface DrawingCopy {
  serial: string;
  person: PersonId;
  stars: PictureStars;
  price: number;
  attempts: number;
  /** What she thought of already. */
  idea: PictureIdea | null;
}

/** A copy whose picture she is still to draw, and how many she draws before it. */
export interface WaitingCopy {
  copy: PictureCopy;
  ahead: number;
  /** Tries that failed. */
  attempts: number;
}

/** The key of the `i`th copy (from 0) of a draw of several; no request's own key has a `#`. */
const partKey = (key: string, i: number): string => `${key}#${i + 1}`;

/** The picture `person` drew under `key`, or why there is none. */
export interface PictureDrawInput {
  person: PersonId;
  key: string;
  serial: string;
  price: number;
  place: ContextKey | null;
  rules: StarRules;
  random: Random;
  /** Epoch ms. */
  now: number;
  /** At most `max` draws since `since` (epoch ms). */
  cap: { max: number | null; since: number };
}

/** What may be changed of a picture of the pool. */
export interface PicturePatch {
  title?: string;
  stars?: 3 | 4;
  state?: PictureState;
  face_x?: number;
  face_y?: number;
  happened_at?: string | null;
}

/** Nothing was drawn: the day is used up (by a draw meanwhile), no picture can come, or it is gone. */
export class PictureDrawError extends Error {
  override readonly name = "PictureDrawError";
  constructor(readonly reason: "daily_cap" | "closed" | "gone") {
    super(reason);
  }
}

const at = (ms: number): Timestamp => toTimestamp(ms);

function pictureOf(row: CardsPictureRow): Picture {
  const { person_id, ...rest } = row;
  return { ...rest, stars: row.stars as PictureStars, person: person_id };
}

function copyOf(row: CardsCopyRow, picture: CardsPictureRow | null): PictureCopy {
  return {
    serial: row.serial,
    person: row.person_id,
    stars: row.stars as PictureStars,
    picture: picture === null ? null : pictureOf(picture),
    price: row.price,
    place: row.place,
    created_at: row.created_at,
  };
}

export class PictureStore {
  readonly #db: Db;
  readonly #events: EventStore;
  /** Told of the files of deleted pictures, once their rows are gone for good. */
  onRemoved: ((files: string[]) => void) | null = null;

  constructor(db: Db, events: EventStore) {
    this.#db = db;
    this.#events = events;
  }

  // ---- pictures -------------------------------------------------------------------------------

  picture(id: string): Picture | null {
    this.#db.ensureOpen();
    const row = this.#db.orm.select().from(cardsPicture).where(eq(cardsPicture.id, id)).get();
    return row === undefined ? null : pictureOf(row);
  }

  /** The pool, by stars and number. */
  pool(state?: PictureState): Picture[] {
    this.#db.ensureOpen();
    const P = cardsPicture;
    return this.#db.orm
      .select()
      .from(P)
      .where(and(isNull(P.person_id), state === undefined ? undefined : eq(P.state, state)))
      .orderBy(asc(P.stars), asc(P.number))
      .all()
      .map(pictureOf);
  }

  /** The pool's pictures of the things named `prefix…`, those not approved too, oldest first. */
  about(prefix: string): Picture[] {
    this.#db.ensureOpen();
    const P = cardsPicture;
    return this.#db.orm
      .select()
      .from(P)
      .where(and(isNull(P.person_id), sql`substr(${P.about}, 1, ${prefix.length}) = ${prefix}`))
      .orderBy(asc(P.created_at), asc(P.id))
      .all()
      .map(pictureOf);
  }

  add(input: NewPicture, now: number): Picture {
    return this.#write(() => {
      const { person, ...rest } = input;
      const number = this.#nextNumber(input.stars);
      this.#db.orm
        .insert(cardsPicture)
        .values({ ...rest, person_id: person, number, created_at: at(now) })
        .run();
      return this.picture(input.id) as Picture;
    });
  }

  /** Changes a picture of the pool; `null` when there is none. Other stars mean a new number. */
  update(id: string, patch: PicturePatch): Picture | null {
    return this.#write(() => {
      const before = this.picture(id);
      if (before === null || before.person !== null) return null;
      const moved = patch.stars !== undefined && patch.stars !== before.stars;
      const set = {
        ...patch,
        ...(moved ? { number: this.#nextNumber(patch.stars as Stars) } : {}),
      };
      if (Object.keys(set).length > 0) {
        this.#db.orm.update(cardsPicture).set(set).where(eq(cardsPicture.id, id)).run();
      }
      // The copies people have follow their picture.
      if (moved) {
        this.#db.orm
          .update(cardsCopy)
          .set({ stars: patch.stars as Stars })
          .where(eq(cardsCopy.picture_id, id))
          .run();
      }
      return this.picture(id);
    });
  }

  #nextNumber(stars: PictureStars): number {
    const row = this.#db.orm
      .select({ n: max(cardsPicture.number) })
      .from(cardsPicture)
      .where(eq(cardsPicture.stars, stars))
      .get();
    return (row?.n ?? 0) + 1;
  }

  /** The files of every person's own pictures. */
  ownFiles(): Set<string> {
    this.#db.ensureOpen();
    const rows = this.#db.orm
      .select({ file: cardsPicture.file })
      .from(cardsPicture)
      .where(sql`${cardsPicture.person_id} IS NOT NULL`)
      .all();
    return new Set(rows.map((r) => r.file));
  }

  // ---- copies ---------------------------------------------------------------------------------

  #copies(where: SQL | undefined): PictureCopy[] {
    this.#db.ensureOpen();
    return this.#db.orm
      .select({ copy: cardsCopy, picture: cardsPicture })
      .from(cardsCopy)
      .leftJoin(cardsPicture, eq(cardsPicture.id, cardsCopy.picture_id))
      .where(where)
      .orderBy(desc(cardsCopy.created_at), desc(cardsCopy.serial))
      .all()
      .map((r) => copyOf(r.copy, r.picture));
  }

  copy(serial: string): PictureCopy | null {
    return this.#copies(eq(cardsCopy.serial, serial))[0] ?? null;
  }

  /** The copies of `person`, newest first. */
  copies(person: PersonId): PictureCopy[] {
    return this.#copies(eq(cardsCopy.person_id, person));
  }

  /** The copy `person` drew under `key`. */
  byKey(person: PersonId, key: string): PictureCopy | null {
    return (
      this.#copies(and(eq(cardsCopy.person_id, person), eq(cardsCopy.draw_key, key)))[0] ?? null
    );
  }

  /** The copies `person` drew at once under `key`, at most `count`, in the order they were drawn. */
  byKeys(person: PersonId, key: string, count: number): PictureCopy[] {
    const keys = Array.from({ length: count }, (_, i) => partKey(key, i));
    return this.#copies(
      and(eq(cardsCopy.person_id, person), inArray(cardsCopy.draw_key, keys)),
    ).reverse();
  }

  luck(person: PersonId): Luck {
    this.#db.ensureOpen();
    const row = this.#db.orm.select().from(cardsLuck).where(eq(cardsLuck.person_id, person)).get();
    return row === undefined ? NO_LUCK : { since4: row.since4, since5: row.since5 };
  }

  /**
   * Draws `person` had since `since` (epoch ms, at most `TALLY_KEPT_MS` back), those they asked her
   * to forget too.
   */
  drawnSince(person: PersonId, since: number): number {
    return this.#tallied(person, TALLY, since);
  }

  /** How many pictures she drew for the pool since `since`, those that came to nothing too. */
  ownDrawnSince(since: number): number {
    return this.#tallied(NOBODY, OWN_TALLY, since);
  }

  /** Counts one she would have drawn at `now` (epoch ms). */
  ownDrawn(now: number): void {
    this.#write(() => this.#tally(NOBODY, OWN_TALLY, now));
  }

  /** Adds a picture she drew for the pool, and counts it. */
  addOwnDrawn(picture: NewPicture, now: number): Picture {
    return this.#write(() => {
      this.#tally(NOBODY, OWN_TALLY, now);
      return this.add(picture, now);
    });
  }

  #tally(person: PersonId, kind: string, now: number): void {
    this.#db.orm
      .insert(cardsTally)
      .values({ person_id: person, kind, at: at(now) })
      .run();
    this.#db.orm
      .delete(cardsTally)
      .where(lt(cardsTally.at, at(now - TALLY_KEPT_MS)))
      .run();
  }

  #tallied(person: PersonId, kind: string, since: number): number {
    this.#db.ensureOpen();
    const T = cardsTally;
    const row = this.#db.orm
      .select({ n: count() })
      .from(T)
      .where(and(eq(T.person_id, person), eq(T.kind, kind), gte(T.at, at(since))))
      .get();
    return row?.n ?? 0;
  }

  /** Draws and writes one copy; a `PictureDrawError` when none can be, and nothing is written. */
  draw(input: PictureDrawInput): PictureCopy {
    const { person, now, random, serial } = input;
    return this.#write(() => {
      const { max, since } = input.cap;
      if (max !== null && this.drawnSince(person, since) >= max) {
        throw new PictureDrawError("daily_cap");
      }
      const pool = this.pool("approved");
      if (!pool.some((p) => p.stars === 3)) throw new PictureDrawError("closed");
      const luck = this.luck(person);
      const has4 = pool.some((p) => p.stars === 4);
      const chances = starChances(input.rules, has4, luck);
      const stars = drawStars(chances, random);
      const picture =
        stars === 5
          ? null
          : pickOne(
              pool.filter((p) => p.stars === stars),
              random,
            );
      const ts = at(now);
      this.#db.orm
        .insert(cardsCopy)
        .values({
          serial,
          person_id: person,
          picture_id: picture?.id ?? null,
          stars,
          state: picture === null ? "drawing" : "ready",
          price: input.price,
          place: input.place,
          created_at: ts,
          draw_key: input.key,
        })
        .run();
      const after = nextLuck(luck, stars);
      this.#db.orm
        .insert(cardsLuck)
        .values({ person_id: person, ...after })
        .onConflictDoUpdate({ target: cardsLuck.person_id, set: after })
        .run();
      this.#tally(person, TALLY, now);
      this.#db.orm.delete(cardsPending).where(eq(cardsPending.serial, serial)).run();
      this.#events.appendNow(
        pictureDrawnWrite(
          {
            serial,
            person,
            stars,
            picture: picture?.id ?? null,
            price: input.price,
            guaranteed: chances[3] === 0,
          },
          ts,
        ),
      );
      return this.copy(serial) as PictureCopy;
    });
  }

  /**
   * Draws one copy for each of `serials`, one after the other by the same rules as `draw`, or none
   * at all. Their times are a millisecond apart, which keeps their order.
   */
  drawSeveral(input: Omit<PictureDrawInput, "serial">, serials: readonly string[]): PictureCopy[] {
    return this.#write(() =>
      serials.map((serial, i) =>
        this.draw({ ...input, serial, key: partKey(input.key, i), now: input.now + i }),
      ),
    );
  }

  /**
   * Turns the newest `EXCHANGE_COPIES` copies of three-star picture `from` into one of `want`, an
   * approved three-star picture they do not have; why not, or the new copy.
   */
  exchange(
    person: PersonId,
    from: string,
    want: string,
    serial: string,
    now: number,
  ): PictureCopy | "too_few" | "owned" | "not_offered" {
    return this.#write(() => {
      const wanted = this.picture(want);
      if (wanted === null || wanted.stars !== 3 || wanted.state !== "approved") {
        return "not_offered";
      }
      const mine = this.copies(person);
      if (mine.some((c) => c.picture?.id === want)) return "owned";
      const same = mine.filter((c) => c.picture?.id === from && c.stars === 3);
      if (same.length <= EXCHANGE_COPIES) return "too_few";
      const spent = same.slice(0, EXCHANGE_COPIES).map((c) => c.serial);
      this.#db.orm.delete(cardsCopy).where(inArray(cardsCopy.serial, spent)).run();
      this.#db.orm
        .insert(cardsCopy)
        .values({
          serial,
          person_id: person,
          picture_id: want,
          stars: 3,
          state: "ready",
          created_at: at(now),
        })
        .run();
      return this.copy(serial) as PictureCopy;
    });
  }

  // ---- pictures for one person -----------------------------------------------------------------------------

  /**
   * The copy whose picture is to be drawn and may be tried at `now`: a moment before five stars,
   * then the oldest.
   */
  nextDrawing(now: number): DrawingCopy | null {
    this.#db.ensureOpen();
    const C = cardsCopy;
    const row = this.#db.orm
      .select()
      .from(C)
      .where(and(eq(C.state, "drawing"), or(isNull(C.next_try_at), lte(C.next_try_at, at(now)))))
      .orderBy(asc(C.stars), asc(C.created_at), asc(C.serial))
      .limit(1)
      .get();
    if (row === undefined) return null;
    // An idea of an older form is thought of again.
    const usable = row.idea !== null && PictureFormSchema.safeParse(row.idea.form).success;
    return {
      serial: row.serial,
      person: row.person_id,
      stars: row.stars as PictureStars,
      price: row.price,
      attempts: row.attempts,
      idea: usable ? row.idea : null,
    };
  }

  /** What she is still to draw for `person`, newest first. */
  waitingOf(person: PersonId, now: number): WaitingCopy[] {
    this.#db.ensureOpen();
    const C = cardsCopy;
    const line = this.#db.orm
      .select({ serial: C.serial, next: C.next_try_at, attempts: C.attempts })
      .from(C)
      .where(eq(C.state, "drawing"))
      .orderBy(asc(C.stars), asc(C.created_at), asc(C.serial))
      .all();
    const theirs = this.#copies(and(eq(C.person_id, person), eq(C.state, "drawing")));
    return theirs.map((copy) => {
      const at = line.findIndex((l) => l.serial === copy.serial);
      const before = line.slice(0, Math.max(at, 0));
      // One that failed and waits for its next try holds nobody up.
      const ahead = before.filter((l) => l.next === null || Date.parse(l.next) <= now).length;
      return { copy, ahead, attempts: line[at]?.attempts ?? 0 };
    });
  }

  /** The five-star copies of `person` that have their picture and were not looked at, oldest first. */
  unopened(person: PersonId): PictureCopy[] {
    const C = cardsCopy;
    return this.#copies(
      and(eq(C.person_id, person), eq(C.stars, 5), eq(C.state, "ready"), isNull(C.opened_at)),
    ).reverse();
  }

  /** `person` looked at the picture of `serial`; nothing for one not theirs or not drawn yet. */
  open(person: PersonId, serial: string, now: number): void {
    const C = cardsCopy;
    this.#write(() => {
      this.#db.orm
        .update(C)
        .set({ opened_at: at(now) })
        .where(
          and(
            eq(C.serial, serial),
            eq(C.person_id, person),
            eq(C.state, "ready"),
            isNull(C.opened_at),
          ),
        )
        .run();
    });
  }

  /** The newest picture that can be drawn; `null`: none. */
  newest(): Picture | null {
    this.#db.ensureOpen();
    const P = cardsPicture;
    const row = this.#db.orm
      .select()
      .from(P)
      .where(and(isNull(P.person_id), eq(P.state, "approved")))
      .orderBy(desc(P.created_at), desc(P.number))
      .limit(1)
      .get();
    return row === undefined ? null : pictureOf(row);
  }

  /** Keeps what she thought of for `serial`; whether the copy is still there. */
  setIdea(serial: string, idea: PictureIdea): boolean {
    return this.#drawing(serial, { idea });
  }

  /** A try to draw `serial` failed; the next one is at `next` (epoch ms). */
  drawingFailed(serial: string, error: string, next: number): boolean {
    return this.#drawing(serial, {
      attempts: sql`${cardsCopy.attempts} + 1`,
      last_error: error.slice(0, 500),
      next_try_at: at(next),
    });
  }

  #drawing(serial: string, set: Parameters<ReturnType<Db["orm"]["update"]>["set"]>[0]): boolean {
    return this.#write(
      () =>
        Number(
          this.#db.orm
            .update(cardsCopy)
            .set(set)
            .where(and(eq(cardsCopy.serial, serial), eq(cardsCopy.state, "drawing")))
            .run().changes,
        ) > 0,
    );
  }

  /** Copy `serial` gets its picture; `null` when the copy is gone (its person was forgotten). */
  fill(
    serial: string,
    drawn: { id: string; file: string; title: string; kind: CardPictureKind; form: JsonValue },
    now: number,
  ): PictureCopy | null {
    return this.#write(() => {
      const copy = this.copy(serial);
      if (copy === null || copy.picture !== null) return null;
      const picture = this.add(
        {
          ...drawn,
          stars: copy.stars,
          happened_at: null,
          person: copy.person,
          face_x: 0.5,
          face_y: 0.35,
          state: "approved",
        },
        now,
      );
      this.#db.orm
        .update(cardsCopy)
        .set({
          state: "ready",
          picture_id: picture.id,
          idea: null,
          next_try_at: null,
          last_error: null,
        })
        .where(eq(cardsCopy.serial, serial))
        .run();
      const moment = this.#db.orm
        .select({ id: cardsMoment.id })
        .from(cardsMoment)
        .where(eq(cardsMoment.copy_serial, serial))
        .get();
      this.#events.appendNow(
        pictureReadyWrite(
          { serial, person: copy.person, picture: picture.id, moment: moment?.id ?? null },
          at(now),
        ),
      );
      return this.copy(serial);
    });
  }

  /** How many copies wait for their picture. */
  waiting(): number {
    this.#db.ensureOpen();
    const C = cardsCopy;
    const row = this.#db.orm.select({ n: count() }).from(C).where(eq(C.state, "drawing")).get();
    return row?.n ?? 0;
  }

  /** What was drawn and paid since `since` (epoch ms), and how many pictures she still has to draw. */
  daySummary(since: number): { copies: number; coins: number; drawing: number } {
    this.#db.ensureOpen();
    const C = cardsCopy;
    const day = this.#db.orm
      .select({
        copies: count(C.draw_key),
        coins: sql<number>`coalesce(sum(${C.price}), 0)`.mapWith(Number),
      })
      .from(C)
      .where(gte(C.created_at, at(since)))
      .get();
    return { copies: day?.copies ?? 0, coins: day?.coins ?? 0, drawing: this.waiting() };
  }

  // ---- people ---------------------------------------------------------------------------------

  /** Deletes the copies, the moments, the luck and the own pictures of `ids`; rows per table. */
  forget(ids: readonly PersonId[]): Record<string, number> {
    const list = [...ids];
    return this.#write(() => {
      const o = this.#db.orm;
      const own = inArray(cardsPicture.person_id, list);
      const files = o
        .select({ file: cardsPicture.file })
        .from(cardsPicture)
        .where(own)
        .all()
        .map((r) => r.file);
      if (files.length > 0) this.#db.afterCommit(() => this.onRemoved?.(files));
      return {
        cards_copy: Number(
          o.delete(cardsCopy).where(inArray(cardsCopy.person_id, list)).run().changes,
        ),
        cards_moment: Number(
          o.delete(cardsMoment).where(inArray(cardsMoment.person_id, list)).run().changes,
        ),
        cards_luck: Number(
          o.delete(cardsLuck).where(inArray(cardsLuck.person_id, list)).run().changes,
        ),
        cards_picture: Number(o.delete(cardsPicture).where(own).run().changes),
      };
    });
  }

  /** `absorb`'s copies and pictures become `keep`'s; the luck keeps the longer runs. */
  merge(keep: PersonId, absorb: PersonId): number {
    return this.#write(() => {
      const p = { keep, absorb };
      this.#db.run(
        `UPDATE cards_copy SET draw_key = draw_key || '#' || serial WHERE person_id = $absorb AND draw_key IN
           (SELECT draw_key FROM cards_copy WHERE person_id = $keep AND draw_key IS NOT NULL)`,
        p,
      );
      this.#db.run(
        `INSERT INTO cards_luck (person_id, since4, since5)
         SELECT $keep, since4, since5 FROM cards_luck WHERE person_id = $absorb
         ON CONFLICT (person_id) DO UPDATE SET since4 = max(since4, excluded.since4), since5 = max(since5, excluded.since5)`,
        p,
      );
      this.#db.orm.delete(cardsLuck).where(eq(cardsLuck.person_id, absorb)).run();
      this.#db.orm
        .update(cardsPicture)
        .set({ person_id: keep })
        .where(eq(cardsPicture.person_id, absorb))
        .run();
      this.#db.orm
        .update(cardsMoment)
        .set({ person_id: keep })
        .where(eq(cardsMoment.person_id, absorb))
        .run();
      return Number(
        this.#db.orm
          .update(cardsCopy)
          .set({ person_id: keep })
          .where(eq(cardsCopy.person_id, absorb))
          .run().changes,
      );
    });
  }

  #write<T>(fn: () => T): T {
    this.#db.ensureOpen();
    return this.#db.tx(fn);
  }
}
