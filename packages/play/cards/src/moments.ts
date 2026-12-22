// The moments she offers to draw (`cards_moment`): in a chat she may say she wants to draw what is
// happening, and only the person it is for may pay to have it, for a few minutes. The picture is a
// copy without stars, drawn for them alone. Nobody can ask for one: whether a person may be offered
// one is decided here, by how long ago the last was, how many there were today, and a chance that is
// rolled once per person and day.

import { createHash } from "node:crypto";
import type { Db, EventStore } from "@miyoria/store";
import { type ContextKey, type PersonId, type Timestamp, toTimestamp } from "@miyoria/types";
import { count, desc, eq, gte, type SQL } from "drizzle-orm";
import { momentBoughtWrite, momentOfferedWrite } from "./events.js";
import type { PictureIdea } from "./picture-artist.js";
import type { PictureCopy, PictureStore } from "./picture-store.js";
import { type CardsMomentRow, cardsCopy, cardsMoment, cardsPending } from "./schema.js";

/** Why no moment can be offered: switched off, not their day, one not long ago, enough for today. */
export type MomentRefusal = "paused" | "off" | "not_today" | "recent" | "day_full";

export interface Moment {
  id: string;
  person: PersonId;
  /** Where she offered it. */
  place: ContextKey;
  price: number;
  /** `refunded`: it could not be drawn and the coins went back. */
  state: "offered" | "bought" | "expired" | "refunded";
  offered_at: Timestamp;
  expires_at: Timestamp;
  /** Once it is bought; its picture is `null` until it is drawn. */
  copy: PictureCopy | null;
}

export interface MomentOffer {
  id: string;
  person: PersonId;
  place: ContextKey;
  idea: PictureIdea;
  price: number;
  /** Epoch ms. */
  now: number;
  until: number;
}

/** A number in [0, 1) that is always the same for `about`. */
export function rolled(about: string): number {
  return createHash("sha256").update(about).digest().readUInt32BE(0) / 2 ** 32;
}

const at = (ms: number): Timestamp => toTimestamp(ms);

export class MomentStore {
  readonly #db: Db;
  readonly #events: EventStore;
  readonly #pictures: PictureStore;

  constructor(db: Db, events: EventStore, pictures: PictureStore) {
    this.#db = db;
    this.#events = events;
    this.#pictures = pictures;
  }

  #one(where: SQL, now: number): Moment | null {
    this.#db.ensureOpen();
    const row = this.#db.orm
      .select()
      .from(cardsMoment)
      .where(where)
      .orderBy(desc(cardsMoment.offered_at), desc(cardsMoment.id))
      .limit(1)
      .get();
    return row === undefined ? null : this.#moment(row, now);
  }

  #moment(row: CardsMomentRow, now: number): Moment {
    const over = row.state === "offered" && row.expires_at <= at(now);
    return {
      id: row.id,
      person: row.person_id,
      place: row.place,
      price: row.price,
      state: over ? "expired" : row.state,
      offered_at: row.offered_at,
      expires_at: row.expires_at,
      copy: row.copy_serial === null ? null : this.#pictures.copy(row.copy_serial),
    };
  }

  get(id: string, now: number): Moment | null {
    return this.#one(eq(cardsMoment.id, id), now);
  }

  /** The newest one offered to `person`. */
  latest(person: PersonId, now: number): Moment | null {
    return this.#one(eq(cardsMoment.person_id, person), now);
  }

  /** How many were offered since `since` (epoch ms), to anyone. */
  offeredSince(since: number): number {
    this.#db.ensureOpen();
    const row = this.#db.orm
      .select({ n: count() })
      .from(cardsMoment)
      .where(gte(cardsMoment.offered_at, at(since)))
      .get();
    return row?.n ?? 0;
  }

  offer(offer: MomentOffer): Moment {
    const { id, person, place, idea, price, now, until } = offer;
    return this.#write(() => {
      this.#db.orm
        .insert(cardsMoment)
        .values({
          id,
          person_id: person,
          place,
          idea,
          price,
          state: "offered",
          offered_at: at(now),
          expires_at: at(until),
        })
        .run();
      this.#events.appendNow(
        momentOfferedWrite({ moment: id, person, price, expires_at: at(until) }, at(now)),
      );
      return this.get(id, now) as Moment;
    });
  }

  /** Moment `id`, paid for under `serial`, becomes a copy to be drawn; `null`: it is gone. */
  buy(id: string, serial: string, now: number): PictureCopy | null {
    return this.#write(() => {
      const o = this.#db.orm;
      const row = o.select().from(cardsMoment).where(eq(cardsMoment.id, id)).get();
      if (row === undefined || row.state !== "offered") return null;
      const { person_id: person, price, place, idea } = row;
      o.insert(cardsCopy)
        .values({
          serial,
          person_id: person,
          stars: 0,
          state: "drawing",
          idea,
          price,
          place,
          created_at: at(now),
        })
        .run();
      o.update(cardsMoment)
        .set({ state: "bought", copy_serial: serial })
        .where(eq(cardsMoment.id, id))
        .run();
      o.delete(cardsPending).where(eq(cardsPending.serial, serial)).run();
      this.#events.appendNow(momentBoughtWrite({ moment: id, person, serial, price }, at(now)));
      return this.#pictures.copy(serial);
    });
  }

  /** The coins of copy `serial` went back: the copy goes and its moment says so. */
  refunded(serial: string): void {
    this.#write(() => {
      this.#db.orm.delete(cardsCopy).where(eq(cardsCopy.serial, serial)).run();
      this.#db.orm
        .update(cardsMoment)
        .set({ state: "refunded", copy_serial: null })
        .where(eq(cardsMoment.copy_serial, serial))
        .run();
    });
  }

  #write<T>(fn: () => T): T {
    this.#db.ensureOpen();
    return this.#db.tx(fn);
  }
}
