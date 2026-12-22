// The tables of the `journey` plugin, as Drizzle definitions: `migrations.ts` holds the SQL
// drizzle-kit generates from them, `STRICT` added, and the store's drift test keeps the two together.
//
// - `journey_state`: one row: where she is and what she is at (`walk.ts`), and the day she last
//   decided whether to go.
// - `journey_find`: what she found, once each, with what she said there.
// - `journey_day`: how far she walked on each day of hers, and that day's diary line.
// - `journey_post`: what she says in the group's channel. One find and one good night a day, by the
//   unique index, and the forest once.
// - `journey_gift`: what people gave her for the road; it goes along on `trip` and is in her house from
//   `home_at` on. `person_id` is `null` once its giver was forgotten: the thing stays.

import { micros } from "@miyoria/store";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import type { Busy, Walk } from "./walk.js";

export const journeyState = sqliteTable(
  "journey_state",
  {
    id: integer().primaryKey(),
    at: micros().notNull(),
    km: real().notNull(),
    trip: integer().notNull(),
    kind: text().$type<NonNullable<Walk["kind"]>>(),
    heading: text().$type<NonNullable<Walk["heading"]>>(),
    until_km: real(),
    busy: text().$type<Busy>(),
    rest_until: micros(),
    home_at: micros(),
    decided_day: text(),
  },
  (t) => [
    check("journey_state_one_check", sql`${t.id} = 1`),
    check("journey_state_km_check", sql`${t.km} >= 0`),
    check("journey_state_kind_check", sql`${t.kind} IN ('walk', 'north')`),
    check("journey_state_heading_check", sql`${t.heading} IN ('north', 'home')`),
    check("journey_state_busy_check", sql`${t.busy} IN ('talking', 'live')`),
  ],
);

export const journeyFind = sqliteTable("journey_find", {
  id: text().primaryKey(),
  at: micros().notNull(),
  /** Her day it was. */
  day: text().notNull(),
  trip: integer().notNull(),
  said: text(),
  /** Tries to have her say something that failed. */
  tries: integer().notNull().default(0),
});

export const journeyDay = sqliteTable("journey_day", {
  /** `2026-12-22`, turning when she gets up. */
  day: text().primaryKey(),
  km: real().notNull(),
  diary: text(),
  written_at: micros(),
});

export const journeyPost = sqliteTable(
  "journey_post",
  {
    id: text().primaryKey(),
    day: text().notNull(),
    kind: text().$type<"find" | "night" | "forest">().notNull(),
    text: text().notNull(),
    /** `sent` is written before it goes out: a stop in between loses it, and never doubles it. */
    state: text().$type<"waiting" | "sent" | "dropped">().notNull(),
    created_at: micros().notNull(),
  },
  (t) => [
    uniqueIndex("journey_post_day_idx").on(t.day, t.kind),
    index("journey_post_state_idx").on(t.state, t.created_at),
    check("journey_post_kind_check", sql`${t.kind} IN ('find', 'night', 'forest')`),
    check("journey_post_state_check", sql`${t.state} IN ('waiting', 'sent', 'dropped')`),
  ],
);

export const journeyGift = sqliteTable(
  "journey_gift",
  {
    id: text().primaryKey(),
    trip: integer().notNull(),
    person_id: text(),
    thing: text().notNull(),
    given_at: micros().notNull(),
    home_at: micros(),
  },
  (t) => [
    uniqueIndex("journey_gift_person_idx").on(t.trip, t.person_id),
    uniqueIndex("journey_gift_thing_idx").on(t.trip, t.thing),
    index("journey_gift_home_idx").on(t.home_at),
  ],
);
