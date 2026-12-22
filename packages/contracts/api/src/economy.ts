// Economy 2.0 for the admins: the economy as a whole, never one person's coins (the people routes
// have those). Every answer of the economy routes carries the currency's name.

import { z } from "zod";
import { route } from "./route.js";

/**
 * The server a per-server thing belongs to or a list is narrowed to: identity's id (what `?space=`
 * takes) and its name (`null` once she left it).
 */
export const ListedSpaceSchema = z
  .object({ id: z.string(), name: z.string().nullable() })
  .meta({ id: "ApiListedSpace" });
export type ListedSpace = z.output<typeof ListedSpaceSchema>;

/** One day of coins issued against coins recovered. */
export const HealthDaySchema = z
  .object({
    /** The local day number. */
    day: z.number(),
    /** When it starts. */
    date: z.string(),
    issued: z.number(),
    recovered: z.number(),
    /** `recovered / issued`; `null` on a day nothing was issued. */
    ratio: z.number().nullable(),
  })
  .meta({ id: "ApiHealthDay" });
export type HealthDay = z.output<typeof HealthDaySchema>;

/**
 * `GET /api/economy/health`. `available` is `false` until a store provides the ledger totals; then
 * there are no days, not made-up ones.
 */
export const EconomyHealthSchema = z
  .object({
    currency: z.string(),
    available: z.boolean(),
    days: z.array(HealthDaySchema),
    /** The last seven days together. */
    week: z.object({ issued: z.number(), recovered: z.number(), ratio: z.number().nullable() }),
    /** A sentence when the week recovered too little of what was issued, else `null`. */
    warn: z.string().nullable(),
  })
  .meta({ id: "ApiEconomyHealth" });
export type EconomyHealth = z.output<typeof EconomyHealthSchema>;

/** One item of her room, with how far the audience got. */
export const RoomItemSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    kind: z.enum(["furniture", "outfit", "background"]),
    kind_label: z.string(),
    price: z.number(),
    funded: z.number(),
    /** How many people gave; never who, and never ranked. */
    backers: z.number(),
    placed: z.boolean(),
  })
  .meta({ id: "ApiRoomItem" });
export type RoomItem = z.output<typeof RoomItemSchema>;

/**
 * Today's three quests as one person sees them (empty for a stranger): one with her, one with
 * other people, one she thought of for them from what she remembers.
 */
export const QuestsViewSchema = z
  .object({
    currency: z.string(),
    quests: z.array(
      z.object({
        id: z.enum(["new_topic", "together", "her_pick"]),
        /** What to do; for `her_pick` her own words once she wrote today's. */
        label: z.string(),
        /** How it gets done (who ticks it). */
        hint: z.string(),
        done: z.boolean(),
        /**
         * `her_pick` only: `her` (from her memories of them), `fallback` (one of the plain ones),
         * `null` while today's is not chosen yet (the person has not looked).
         */
        by: z.enum(["her", "fallback"]).nullable(),
      }),
    ),
    /** What each pays, and what finishing all three adds. */
    reward: z.number(),
    bonus: z.number(),
    bonus_done: z.boolean(),
    earned_today: z.number(),
    cap: z.number(),
  })
  .meta({ id: "ApiQuestsView" });
export type QuestsView = z.output<typeof QuestsViewSchema>;

export const economy = {
  health: route
    .meta({ audience: "admin", permission: null })
    .route({ method: "GET", path: "/api/economy/health" })
    .output(EconomyHealthSchema),
  /** Her room, every item with how far the audience got. */
  room: route
    .meta({ audience: "admin", permission: null })
    .route({ method: "GET", path: "/api/economy/room" })
    .output(z.object({ currency: z.string(), room: z.array(RoomItemSchema) })),
};

/** The one economy route that is about a person; it joins the `people` group. */
export const peopleEconomy = {
  /** Today's three quests as that person sees them; `404` for someone she does not know. */
  quests: route
    .meta({ audience: "admin", permission: null })
    .route({ method: "GET", path: "/api/people/{id}/quests" })
    .input(z.object({ params: z.object({ id: z.string() }) }))
    .output(QuestsViewSchema),
};
