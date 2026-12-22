import { z } from "zod";

/**
 * `[modules.osu]`: she plays osu! through osu-rl's test mode, a program of its own that runs an
 * offline build of the game (docs/OPERATIONS.md). Off unless `enabled = true`.
 *
 * ```toml
 * [modules.osu]
 * enabled = true
 * stars = 5.5
 * ```
 */
export const OsuConfigSchema = z.object({
  /** osu-rl's test mode. */
  url: z.url().default("http://127.0.0.1:8780"),
  /** The map mirror she searches (osu.direct's API v2). Test mode has a mirror setting of its own. */
  mirror: z.url().default("https://osu.direct"),
  /** Who may ask her for a map. */
  permission: z.string().default("queue.request"),
  /** The difficulty she takes when nobody says one. */
  stars: z.number().min(0).max(15).default(5.5),
  /** Harder and longer maps are refused. */
  max_stars: z.number().min(0).max(15).default(9),
  max_minutes: z.number().positive().max(15).default(6),
  /** Maps waiting at once, and of one person. */
  max_waiting: z.number().int().positive().default(5),
  max_waiting_per_person: z.number().int().positive().default(2),
  /** With nothing worth a word, she is told how it goes after this long. */
  talk_every_s: z.number().positive().default(30),
  /** At least this long between two moments of one map (its start and end always count). */
  talk_gap_s: z.number().nonnegative().default(12),
  /** The game's window is closed after this long without a map. 0: left open. */
  close_after_s: z.number().nonnegative().default(60),
  timeout_ms: z.number().int().positive().default(20_000),
});
export type OsuConfig = z.output<typeof OsuConfigSchema>;
