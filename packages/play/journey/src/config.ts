import { z } from "zod";

/**
 * `[modules.journey]`: the snowfield she lives in and walks when she is free (docs/OPERATIONS.md).
 *
 * ```toml
 * [modules.journey]
 * channel = "discord:<guild id>:<channel id>"
 * ```
 */
export const JourneyConfigSchema = z.object({
  /** Where she says what she found and good night; empty: nowhere, only the page shows it. */
  channel: z.string().trim().default(""),
  km_per_hour: z.number().positive().max(50).default(3),
  /** Her waking hours, local: from `wake_hour` to `sleep_hour` (past midnight when it is smaller). */
  wake_hour: z.number().int().min(0).max(23).default(11),
  sleep_hour: z.number().int().min(0).max(24).default(23),
  /** How long she stays at a thing she found. */
  rest_minutes: z.number().min(0).max(720).default(20),
  utc_offset_minutes: z.number().int().min(-840).max(840).default(480),
});
export type JourneyConfig = z.output<typeof JourneyConfigSchema>;
