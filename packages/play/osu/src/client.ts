// osu-rl's test mode over HTTP (`testmode/app.py`): the queue of maps, what is being played and how
// it goes. It listens on this machine only.

import { z } from "zod";

/** A failure worth telling her in words. */
export class OsuError extends Error {
  override readonly name = "OsuError";
}

const LiveSchema = z.object({
  accuracy: z.number().nullable(),
  combo: z.number(),
  max_combo: z.number(),
  miss: z.number(),
});

const NowSchema = z.object({
  id: z.number(),
  path: z.string(),
  title: z.string(),
  stars: z.number().nullish(),
  phase: z.string(),
  length_ms: z.number().nullish(),
  game_ms: z.number().nullish(),
  /** 1.5 with DT, 0.75 with HT. */
  rate: z.number().nullish(),
  live: LiveSchema.nullish(),
});

const StateSchema = z.object({
  paused: z.boolean(),
  now: NowSchema.nullable(),
  queue: z.array(z.object({ id: z.number(), path: z.string() })),
  last: z
    .object({
      no: z.number(),
      accuracy: z.number().nullish(),
      error: z.string().nullish(),
      skipped: z.boolean().nullish(),
      miss: z.number().nullish(),
    })
    .nullable(),
});
export type TestModeState = z.output<typeof StateSchema>;

const DiffSchema = z.object({
  id: z.number().int(),
  version: z.string(),
  stars: z.number(),
  /** Seconds. */
  length: z.number(),
});
export type Diff = z.output<typeof DiffSchema>;

const SetSchema = z.object({
  set_id: z.number().int(),
  artist: z.string().nullish(),
  title: z.string().nullish(),
  /** The difficulty the link named. */
  chosen: z.number().int().nullish(),
  diffs: z.array(DiffSchema),
});

export interface MapSet {
  id: number;
  artist: string;
  title: string;
  diffs: Diff[];
}

/** The beatmap id of a map's file: test mode names a downloaded map `<id>.osu`. */
export function beatmapOf(path: string): number | null {
  const m = /(?:^|[\\/])(\d+)\.osu$/.exec(path);
  return m ? Number(m[1]) : null;
}

export class TestMode {
  constructor(
    private readonly url: string,
    private readonly timeoutMs: number,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async #call(path: string, body?: object, signal?: AbortSignal): Promise<unknown> {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    let res: Response;
    try {
      res = await this.fetcher(new URL(path, this.url), {
        method: body === undefined ? "GET" : "POST",
        ...(body === undefined
          ? {}
          : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch {
      throw new OsuError("osu! 的程式現在沒開");
    }
    const data: unknown = await res.json().catch(() => null);
    if (res.ok) return data;
    const why = z.object({ error: z.string() }).safeParse(data);
    throw new OsuError(why.success ? why.data.error.slice(0, 200) : `osu! 回了 ${res.status}`);
  }

  async state(signal?: AbortSignal): Promise<TestModeState> {
    return StateSchema.parse(await this.#call("/api/state", undefined, signal));
  }

  /** The set behind an osu.ppy.sh link or a beatmap id, and the difficulty it named. */
  async set(link: string, signal?: AbortSignal): Promise<{ set: MapSet; chosen: number | null }> {
    const d = SetSchema.parse(await this.#call("/api/set", { q: link }, signal));
    return {
      set: { id: d.set_id, artist: d.artist ?? "", title: d.title ?? "", diffs: d.diffs },
      chosen: d.chosen ?? null,
    };
  }

  /** Downloads the set and puts one difficulty in the queue. Test mode must have seen the set. */
  async queue(set: number, beatmap: number, signal?: AbortSignal): Promise<void> {
    await this.#call("/api/queue", { set_id: set, beatmaps: [beatmap] }, signal);
  }

  /** Stops the map being played. */
  async skip(): Promise<void> {
    await this.#call("/api/skip", {});
  }

  async clear(): Promise<void> {
    await this.#call("/api/clear", {});
  }

  async resume(): Promise<void> {
    await this.#call("/api/pause", { paused: false });
  }

  /** Closes the game's window; the next map opens it again. */
  async closeGame(): Promise<void> {
    await this.#call("/api/restart_game", {});
  }
}
