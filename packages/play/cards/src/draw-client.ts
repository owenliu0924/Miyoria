// The drawing service (`services/draw`) over HTTP: one picture for one prompt. It listens on this
// machine only, draws one job at a time and loads the model for each, so a picture takes minutes.

import { sleep } from "@miyoria/runtime/kernel";
import { z } from "zod";

/** The service is off, refused the job, or could not draw it. */
export class DrawError extends Error {
  override readonly name = "DrawError";
}

const JobSchema = z.object({
  state: z.enum(["queued", "running", "done", "failed", "cancelled"]),
  error: z.string().nullable(),
});

export interface DrawJob {
  prompt: string;
  negative: string;
  /** [height, width]. */
  size: readonly [number, number];
  seed: number;
  lora: number;
}

const POLL_MS = 3_000;
const CALL_MS = 15_000;
const MAX_BYTES = 20 * 1024 * 1024;
const PNG = [0x89, 0x50, 0x4e, 0x47];

export class DrawClient {
  constructor(
    readonly url: string,
    readonly pollMs = POLL_MS,
  ) {}

  /** Draws `job` and gives the PNG; an aborted `signal` cancels it at the service too. */
  async draw(job: DrawJob, signal: AbortSignal): Promise<Uint8Array> {
    const { seed, ...rest } = job;
    const made = await this.#call("/jobs", signal, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...rest, seeds: [seed] }),
    });
    const { id } = z.object({ id: z.string().regex(/^[0-9a-f]+$/) }).parse(await made.json());
    try {
      for (;;) {
        const { state, error } = JobSchema.parse(
          await (await this.#call(`/jobs/${id}`, signal)).json(),
        );
        if (state === "done") break;
        if (state === "failed" || state === "cancelled") throw new DrawError(error ?? state);
        await sleep(this.pollMs, signal);
      }
    } catch (error) {
      if (signal.aborted) {
        await this.#call(`/jobs/${id}`, null, { method: "DELETE" }).catch(() => {});
      }
      throw error;
    }
    const bytes = new Uint8Array(await (await this.#call(`/jobs/${id}/0`, signal)).arrayBuffer());
    if (bytes.length > MAX_BYTES || PNG.some((b, i) => bytes[i] !== b)) {
      throw new DrawError("the drawing service did not answer with a picture");
    }
    return bytes;
  }

  async #call(path: string, signal: AbortSignal | null, init: RequestInit = {}): Promise<Response> {
    const timeout = AbortSignal.timeout(CALL_MS);
    let response: Response;
    try {
      response = await fetch(new URL(path, this.url), {
        ...init,
        signal: signal === null ? timeout : AbortSignal.any([signal, timeout]),
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new DrawError("the drawing service does not answer");
    }
    if (!response.ok) {
      throw new DrawError(
        `the drawing service answered ${response.status}: ${(await response.text()).slice(0, 200)}`,
      );
    }
    return response;
  }
}
