// What drawing any picture has in common: the drawing service's job for a form, and how long a
// failure waits before the next try.

import { randomInt } from "node:crypto";
import type { JsonValue } from "@miyoria/types";
import type { DrawJob } from "./draw-client.js";
import {
  PICTURE_NEGATIVE,
  PICTURE_SIZE,
  type PictureForm,
  picturePrompt,
} from "./picture-prompt.js";

/** Draws a picture (`DrawClient.draw`). */
export type Draw = (job: DrawJob, signal: AbortSignal) => Promise<Uint8Array>;

/** The first wait after a failed drawing; it doubles up to `RETRY_MAX_MS`. */
export const RETRY_MIN_MS = 5 * 60_000;
export const RETRY_MAX_MS = 6 * 3_600_000;

/** The wait after a failure that `failures` others came before. */
export const retryWait = (failures: number): number =>
  Math.min(RETRY_MIN_MS * 2 ** Math.min(failures, 20), RETRY_MAX_MS);

/** Draws `form` with a new seed; the picture's form is it with the seed. */
export async function paint(
  draw: Draw,
  form: PictureForm,
  signal: AbortSignal,
): Promise<{ image: Uint8Array; form: JsonValue }> {
  const { prompt, lora } = picturePrompt(form);
  const seed = randomInt(2 ** 32);
  const job = { prompt, negative: PICTURE_NEGATIVE, size: PICTURE_SIZE, seed, lora };
  return { image: await draw(job, signal), form: { ...form, seed } };
}
