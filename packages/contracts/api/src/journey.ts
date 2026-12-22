// Her world: the one snowfield she walks in when she is free, the same for everybody. There is one
// of her, in one place; a person's own part is the one thing they gave her for this trip.
//
// * Public: `GET /api/public/journey`: where she is, what she found, her diary, what she carries and
//   what is in her house.
// * Member: `GET /api/member/journey` (the same, with whose gift is the asker's and whether they may
//   give one), `POST /api/member/journey/gift` `{ id }` (free, once per person per trip; `409` when
//   it cannot be given now, `404` for a thing that is not on the list).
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

/** A thing in her house: given for the road and brought home, or a present she kept. */
export const JourneyHomeThingSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    /** When it came to her house. */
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
    /** What she carries. Who gave it is only ever told as `yours`. */
    carrying: z.array(z.object({ id: z.string(), name: z.string(), yours: z.boolean() })),
    /** What is in her house, newest first: things people gave her stay there for good. */
    home: z.array(JourneyHomeThingSchema),
  })
  .meta({ id: "ApiJourney" });
export type Journey = z.output<typeof JourneySchema>;

/** Whether the asker may give her something for the road, and what there is to give. */
export const JourneyGiftSchema = z
  .object({
    can: z.boolean(),
    /** Why not, to show as it is. */
    why: z.string().nullable(),
    things: z.array(z.object({ id: z.string(), name: z.string() })),
  })
  .meta({ id: "ApiJourneyGift" });
export type JourneyGift = z.output<typeof JourneyGiftSchema>;

/** `GET /api/member/journey`. */
export const MemberJourneySchema = JourneySchema.extend({ gift: JourneyGiftSchema }).meta({
  id: "ApiMemberJourney",
});
export type MemberJourney = z.output<typeof MemberJourneySchema>;

export const JourneyGiftRequestSchema = z
  .strictObject({ id: z.string().min(1).max(40) })
  .meta({ id: "ApiJourneyGiftRequest" });
export type JourneyGiftRequest = z.input<typeof JourneyGiftRequestSchema>;

const member = () => route.meta({ audience: "member", permission: null, limited: true });

export const journey = {
  mine: member().route({ method: "GET", path: "/api/member/journey" }).output(MemberJourneySchema),
  gift: member()
    .route({ method: "POST", path: "/api/member/journey/gift" })
    .input(z.object({ body: JourneyGiftRequestSchema }))
    .output(MemberJourneySchema),
};

export const journeyPublic = {
  view: route
    .meta({ audience: "public", permission: null })
    .route({ method: "GET", path: "/api/public/journey" })
    .output(JourneySchema),
};
