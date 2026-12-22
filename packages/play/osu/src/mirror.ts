// Finding maps: osu.direct's public API v2 (search, recommendations). Titles and names are written
// by map makers, so they are data. Test mode downloads the maps itself.

import { z } from "zod";
import { type Diff, type MapSet, OsuError } from "./client.js";

/** Ranked, approved, qualified and loved maps were looked at by people; the rest come after. */
const CHECKED = new Set(["ranked", "approved", "qualified", "loved"]);
const RESULTS = 40;
const AGENT = "miyoria-osu/1.0";

const BeatmapSchema = z.object({
  id: z.number().int(),
  beatmapset_id: z.number().int(),
  version: z.string().nullish(),
  difficulty_rating: z.number().nullish(),
  total_length: z.number().nullish(),
  mode_int: z.number().nullish(),
});

const SetSchema = z.object({
  id: z.number().int(),
  artist: z.string().nullish(),
  title: z.string().nullish(),
  status: z.string().nullish(),
  play_count: z.number().nullish(),
  nsfw: z.boolean().nullish(),
  beatmaps: z.array(BeatmapSchema).default([]),
});

/** An answer's items that have the expected shape; one odd item does not lose the rest. */
function each<T>(data: unknown, schema: z.ZodType<T>): T[] {
  if (!Array.isArray(data)) throw new OsuError("圖譜站的回答看不懂");
  return data.flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

export class Mirror {
  constructor(
    private readonly base: string,
    private readonly timeoutMs: number,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async #get(path: string, query: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
    const url = new URL(path, this.base);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    const timeout = AbortSignal.timeout(this.timeoutMs);
    let res: Response;
    try {
      res = await this.fetcher(url, {
        headers: { "user-agent": AGENT },
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch {
      throw new OsuError("連不上圖譜站");
    }
    if (res.status === 429) throw new OsuError("圖譜站說太頻繁了,等一下再找");
    if (!res.ok) throw new OsuError(`圖譜站回了 ${res.status}`);
    return res.json().catch(() => null);
  }

  /** Sets with an osu!standard difficulty that match `text`: checked maps first, most played first. */
  async search(text: string, signal?: AbortSignal): Promise<MapSet[]> {
    const data = await this.#get(
      "/api/v2/search",
      { q: text, mode: "0", amount: String(RESULTS) },
      signal,
    );
    return each(data, SetSchema)
      .filter((s) => s.nsfw !== true)
      .map((s) => ({
        checked: CHECKED.has(s.status ?? ""),
        plays: s.play_count ?? 0,
        set: { id: s.id, artist: s.artist ?? "", title: s.title ?? "", diffs: diffsOf(s.beatmaps) },
      }))
      .filter((s) => s.set.diffs.length > 0)
      .sort((a, b) => Number(b.checked) - Number(a.checked) || b.plays - a.plays)
      .map((s) => s.set);
  }

  /** Ranked maps around `stars`, picked by the mirror. */
  async recommend(stars: number, amount: number, signal?: AbortSignal): Promise<Diff[]> {
    const data = await this.#get(
      "/api/v2/recommend",
      {
        mode: "0",
        status: "1",
        amount: String(amount),
        minStars: String(Math.max(0, stars - 0.5)),
        maxStars: String(stars + 0.5),
      },
      signal,
    );
    return diffsOf(each(data, BeatmapSchema));
  }
}

function diffsOf(beatmaps: z.output<typeof BeatmapSchema>[]): Diff[] {
  return beatmaps
    .filter((b) => (b.mode_int ?? 0) === 0)
    .map((b) => ({
      id: b.id,
      version: b.version ?? "?",
      stars: b.difficulty_rating ?? 0,
      length: b.total_length ?? 0,
    }))
    .sort((a, b) => a.stars - b.stars);
}
