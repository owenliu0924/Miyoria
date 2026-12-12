// Karaoke's record on the event log, from when online karaoke ran (removed; docs/archive/karaoke.md):
// a singing that Core scored was one `karaoke.scored`, the singer's (their DM scope, kept a year
// like the cards); a singing whose recording was scored later had a second one, `source: "voice"`.
// Nothing appends one any more; the definition stays so the log's existing events keep their scope
// and tier (`KARAOKE_EVENTS`, the store's registry).

import { z } from "zod";
import { defineEvent } from "./registry.js";

/** A `karaoke.scored` payload. */
export const KaraokeScoredSchema = z
  .object({
    session: z.string(),
    song: z.string(),
    /** Untrusted (from YouTube). */
    title: z.string(),
    person: z.string().nullable(),
    total: z.number(),
    pitch: z.number(),
    stability: z.number(),
    rhythm: z.number(),
    expression: z.number(),
    /** Flagged as not sung (§9): shown, never a best. */
    unranked: z.boolean(),
    /**
     * `estimate`: from the pitch the browser detected; `voice`: from the recording of the singer
     * (the official score, a second event of the same session). Older events: `estimate`.
     */
    source: z.enum(["estimate", "voice"]).default("estimate"),
  })
  .meta({ id: "EventsKaraokeScored" });
export type KaraokeScoredData = z.output<typeof KaraokeScoredSchema>;

export const KaraokeScored = defineEvent({
  type: "karaoke.scored",
  v: 1,
  data: KaraokeScoredSchema,
  scope: "dm",
  tier: "long",
});

export const KARAOKE_EVENTS = [KaraokeScored] as const;
