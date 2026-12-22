// Her world: the one snowfield she walks in when she is free, the same for everybody. There is one
// of her, in one place. What people give her comes by the ordinary gifts (`gifts.ts`): the objects she
// took are in her house, and some go along when she sets out.
//
// * Public: `GET /api/public/journey`: where she is, what she found, her diary, what she carries and
//   what is in her house.
// * Member: `GET /api/member/journey` (the same, with which things the asker gave).
//
// A thing she has not found yet is never sent: `unknown` only says how many are left. Without the
// journey module these are a `503`.

import { z } from "zod";
import { route } from "./route.js";

/** Something she found, kept where it is. */
export const JourneyFindSchema = z
  .object({
    /** `pole`, `sledge`, `crack`, `pole-2`, `glove`, `chair`, `cone`, `lone-tree`, `forest`, `loud-snow`, `footprints`, `clearing`. */
    id: z.string(),
    km: z.number(),
    title: z.string(),
    at: z.string(),
    /** What she said and did there; `null` until she has said something. */
    said: z.string().nullable(),
    /** Her own drawing of it, once it is approved: an address to show. */
    picture: z.string().nullable(),
  })
  .meta({ id: "ApiJourneyFind" });
export type JourneyFind = z.output<typeof JourneyFindSchema>;

/** A thing in her house: a present she took. */
export const JourneyHomeThingSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    /** What it looks like standing there; `parcel` when nobody said. */
    form: z.enum(["parcel", "jar", "drawing", "plush", "box"]),
    /** When she took it. */
    at: z.string(),
    /** Who gave it, by the public gift list's rule; `null`: they are not to be named. */
    by: z.string().nullable(),
    /** The person asking gave it; always `false` in the public view. */
    yours: z.boolean(),
  })
  .meta({ id: "ApiJourneyHomeThing" });
export type JourneyHomeThing = z.output<typeof JourneyHomeThingSchema>;

/** `GET /api/public/journey`. */
export const JourneySchema = z
  .object({
    place: z.enum(["home", "field", "forest"]),
    /** Kilometres north of the house, one decimal. */
    km: z.number(),
    /**
     * She is walking now: `km` was right at `at`; add `km_per_hour` since then (on the way `home`:
     * take it away), never past `next_km`.
     */
    walking: z.boolean(),
    heading: z.enum(["north", "home"]).nullable(),
    km_per_hour: z.number(),
    /**
     * As far as she surely gets before anything can change, a few minutes ahead: ask again by then.
     * It says nothing of where the next thing is. `null` while she stands still.
     */
    next_km: z.number().nullable(),
    at: z.string(),
    sleeping: z.boolean(),
    /** Why she stands still. */
    pause: z.enum(["talking", "live", "night", "resting"]).nullable(),
    /** Where the forest begins. */
    forest_km: z.number(),
    today_km: z.number(),
    /** What she found so far, by distance. */
    finds: z.array(JourneyFindSchema),
    /** How many things she has not found yet. */
    unknown: z.number().int(),
    /** Her last diary lines, newest first, at most 5. */
    diary: z.array(z.object({ day: z.string(), text: z.string() })),
    /** What she has with her, of the things from her house. Who gave it is only told as `yours`. */
    carrying: z.array(z.object({ id: z.string(), name: z.string(), yours: z.boolean() })),
    /** What is in her house now, newest first; what she carries is not in it meanwhile. */
    home: z.array(JourneyHomeThingSchema),
  })
  .meta({ id: "ApiJourney" });
export type Journey = z.output<typeof JourneySchema>;

export const journey = {
  mine: route
    .meta({ audience: "member", permission: null, limited: true })
    .route({ method: "GET", path: "/api/member/journey" })
    .output(JourneySchema),
};

export const journeyPublic = {
  view: route
    .meta({ audience: "public", permission: null })
    .route({ method: "GET", path: "/api/public/journey" })
    .output(JourneySchema),
};
