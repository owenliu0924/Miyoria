// The `journey` plugin's tables on the store's database (`schema.ts`). The world is one, for
// everybody, and nothing in it is a person's: what they gave her is kept with the economy's gifts.

import { type CategoryData, type Db, type StorePlugin, tablePart } from "@miyoria/store";
import { newId, type Timestamp, toTimestamp } from "@miyoria/types";
import { and, asc, desc, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import { journeySchema } from "./migrations.js";
import { journeyDay, journeyFind, journeyPost, journeyState } from "./schema.js";
import { type Advanced, atHome, dayOf, type Walk, type WalkRules } from "./walk.js";

export type FoundRow = typeof journeyFind.$inferSelect;
export type DayRow = typeof journeyDay.$inferSelect;
export type PostRow = typeof journeyPost.$inferSelect;
export type PostKind = PostRow["kind"];

const at = (ms: number): Timestamp => toTimestamp(ms);
const ms = (ts: Timestamp | null): number | null => (ts === null ? null : Date.parse(ts));

export class JourneyStore {
  constructor(private readonly db: Db) {}

  // ---- where she is ---------------------------------------------------------------------------

  /** Where she was when it was last written; `null`: the world has not begun. */
  walk(): {
    walk: Walk;
    decided: string | null;
    carrying: string[];
    packed_at: Timestamp | null;
  } | null {
    this.db.ensureOpen();
    const row = this.db.orm.select().from(journeyState).get();
    if (row === undefined) return null;
    const { id: _, decided_day, carrying, packed_at, ...rest } = row;
    return {
      walk: {
        ...rest,
        at: Date.parse(row.at),
        rest_until: ms(row.rest_until),
        home_at: ms(row.home_at),
      },
      decided: decided_day,
      carrying,
      packed_at,
    };
  }

  /** The world begins, with her at home. */
  begin(now: number): Walk {
    const walk = atHome(now, 1);
    this.save(walk);
    return walk;
  }

  save(walk: Walk): void {
    const row = {
      ...walk,
      at: at(walk.at),
      rest_until: walk.rest_until === null ? null : at(walk.rest_until),
      home_at: walk.home_at === null ? null : at(walk.home_at),
    };
    this.#write(() =>
      this.db.orm
        .insert(journeyState)
        .values({ id: 1, ...row })
        .onConflictDoUpdate({ target: journeyState.id, set: row })
        .run(),
    );
  }

  /** She leaves with `carrying`. */
  leave(walk: Walk, carrying: string[]): void {
    this.#write(() => {
      this.save(walk);
      this.db.orm
        .update(journeyState)
        .set({ carrying, packed_at: at(walk.at) })
        .run();
    });
  }

  decided(day: string): void {
    this.#write(() => this.db.orm.update(journeyState).set({ decided_day: day }).run());
  }

  /** Writes how far she got (`advance`), and what came of it, at once. */
  advanced({ walk, walked, finds, ended }: Advanced, r: WalkRules): void {
    this.#write(() => {
      this.save(walk);
      for (const [day, km] of walked) {
        this.db.orm
          .insert(journeyDay)
          .values({ day, km })
          .onConflictDoUpdate({
            target: journeyDay.day,
            set: { km: sql`${journeyDay.km} + excluded.km` },
          })
          .run();
      }
      for (const f of finds) {
        // No trip can have ended between the find and now without being in `ended`.
        const trip = ended.find((e) => e.at >= f.at)?.trip ?? walk.trip;
        this.db.orm
          .insert(journeyFind)
          .values({ id: f.id, at: at(f.at), day: dayOf(f.at, r), trip })
          .onConflictDoNothing()
          .run();
      }
      // She is home, and what she had with her too.
      if (ended.length > 0) this.db.orm.update(journeyState).set({ carrying: [] }).run();
    });
  }

  // ---- finds and days -------------------------------------------------------------------------

  /** What she found, in the order she did. */
  finds(): FoundRow[] {
    this.db.ensureOpen();
    return this.db.orm.select().from(journeyFind).orderBy(asc(journeyFind.at)).all();
  }

  day(day: string): DayRow | null {
    this.db.ensureOpen();
    return this.db.orm.select().from(journeyDay).where(eq(journeyDay.day, day)).get() ?? null;
  }

  /** Days with a diary line, newest first. */
  diary(limit: number): { day: string; text: string }[] {
    this.db.ensureOpen();
    return this.db.orm
      .select({ day: journeyDay.day, text: sql<string>`${journeyDay.diary}` })
      .from(journeyDay)
      .where(isNotNull(journeyDay.diary))
      .orderBy(desc(journeyDay.day))
      .limit(limit)
      .all();
  }

  /** Days she walked on that have no diary line yet, oldest first. */
  unwritten(): DayRow[] {
    this.db.ensureOpen();
    return this.db.orm
      .select()
      .from(journeyDay)
      .where(and(isNull(journeyDay.diary), gt(journeyDay.km, 0)))
      .orderBy(asc(journeyDay.day))
      .all();
  }

  /** What she said at a find, and what of it goes to the channel (`null`: nothing). */
  said(id: string, said: string, post: { day: string; kind: PostKind } | null, now: number): void {
    this.#write(() => {
      this.db.orm.update(journeyFind).set({ said }).where(eq(journeyFind.id, id)).run();
      if (post !== null) this.#post(post.day, post.kind, said, now);
    });
  }

  saidNothing(id: string): void {
    this.#write(() =>
      this.db.orm
        .update(journeyFind)
        .set({ tries: sql`${journeyFind.tries} + 1` })
        .where(eq(journeyFind.id, id))
        .run(),
    );
  }

  /** The diary line of `day`; `post`: it is said in the channel too. */
  wrote(day: string, diary: string, post: boolean, now: number): void {
    this.#write(() => {
      this.db.orm
        .update(journeyDay)
        .set({ diary, written_at: at(now) })
        .where(eq(journeyDay.day, day))
        .run();
      if (post) this.#post(day, "night", diary, now);
    });
  }

  // ---- posts ----------------------------------------------------------------------------------

  /** One of a kind a day: a second is not said. */
  #post(day: string, kind: PostKind, text: string, now: number): void {
    this.db.orm
      .insert(journeyPost)
      .values({ id: newId(), day, kind, text, state: "waiting", created_at: at(now) })
      .onConflictDoNothing()
      .run();
  }

  waiting(): PostRow[] {
    this.db.ensureOpen();
    return this.db.orm
      .select()
      .from(journeyPost)
      .where(eq(journeyPost.state, "waiting"))
      .orderBy(asc(journeyPost.created_at), asc(journeyPost.id))
      .all();
  }

  /** Takes a waiting post to be sent or dropped; `null` when it does not wait any more. */
  settle(id: string, state: "sent" | "dropped"): PostRow | null {
    return this.#write(
      () =>
        this.db.orm
          .update(journeyPost)
          .set({ state })
          .where(and(eq(journeyPost.id, id), eq(journeyPost.state, "waiting")))
          .returning()
          .get() ?? null,
    );
  }

  #write<T>(fn: () => T): T {
    this.db.ensureOpen();
    return this.db.tx(fn);
  }
}

const journeyData: readonly CategoryData[] = [
  {
    category: "inner",
    parts: [
      tablePart("journey_state", "journey_state", "node", "at", "id", {
        id: "num",
        at: "ts",
        km: "num",
        trip: "num",
        kind: "text",
        heading: "text",
        until_km: "num",
        busy: "text",
        rest_until: "ts",
        home_at: "ts",
        decided_day: "text",
        carrying: "json",
        packed_at: "ts",
      }),
      tablePart("journey_find", "journey_find", "node", "at", "at", {
        id: "text",
        at: "ts",
        day: "text",
        trip: "num",
        said: "text",
        tries: "num",
      }),
      tablePart("journey_day", "journey_day", "node", "written_at", "day", {
        day: "text",
        km: "num",
        diary: "text",
        written_at: "ts",
      }),
      tablePart("journey_post", "journey_post", "node", "created_at", "created_at, id", {
        id: "text",
        day: "text",
        kind: "text",
        text: "text",
        state: "text",
        created_at: "ts",
      }),
    ],
  },
];

/** The `journey` plugin's tables and code (`StorePlugin`). */
export const journeyTables: StorePlugin<JourneyStore> = {
  schema: journeySchema,
  open: ({ db }) => new JourneyStore(db),
  data: journeyData,
};
