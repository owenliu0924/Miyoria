// She plays osu!: which map a request means, the queue, and what a play tells her. Test mode and
// the mirror are fakes behind `fetch`.

import type { GamePlayData } from "@miyoria/types";
import { describe, expect, it } from "vitest";
import { TestMode } from "../src/client.js";
import { type OsuConfig, OsuConfigSchema } from "../src/config.js";
import { Mirror } from "../src/mirror.js";
import { Moments } from "../src/moments.js";
import { OsuPlayer, readMap } from "../src/player.js";

const ME = { key: null, name: null };
const MIA = { key: "discord:1", name: "Mia" };

interface FakeMap {
  id: number;
  stars: number;
  length?: number;
  mode?: number;
}

function set(id: number, title: string, maps: FakeMap[], status = "ranked", plays = 1) {
  return {
    id,
    artist: "A",
    title,
    status,
    play_count: plays,
    beatmaps: maps.map((m) => ({
      id: m.id,
      beatmapset_id: id,
      version: `v${m.id}`,
      difficulty_rating: m.stars,
      total_length: m.length ?? 90,
      mode_int: m.mode ?? 0,
    })),
  };
}

function rig(sets: ReturnType<typeof set>[], over: Partial<OsuConfig> = {}) {
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  const state = {
    paused: false,
    now: null as Record<string, unknown> | null,
    queue: [] as { id: number; path: string }[],
    last: null as Record<string, unknown> | null,
  };
  let down = false;
  const known = new Set<number>();
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
  const fetcher = (async (input: URL, init?: RequestInit) => {
    const url = new URL(input);
    const path = url.pathname;
    if (url.host === "mirror.test") {
      if (path.endsWith("/search")) return json(sets);
      return json(sets.flatMap((s) => s.beatmaps));
    }
    if (down) throw new TypeError("fetch failed");
    if (path === "/api/state") return json(state);
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    calls.push({ path, body });
    if (path === "/api/set") {
      const m = /\/(beatmaps|beatmapsets)\/(\d+)/.exec(String(body.q));
      const id = Number(m?.[2]);
      const found = sets.find((s) =>
        m?.[1] === "beatmapsets" ? s.id === id : s.beatmaps.some((b) => b.id === id),
      );
      if (!found) return json({ error: "no such map" }, 400);
      known.add(found.id);
      return json({
        set_id: found.id,
        artist: found.artist,
        title: found.title,
        chosen: m?.[1] === "beatmaps" ? id : null,
        diffs: found.beatmaps.map((b) => ({
          id: b.id,
          version: b.version,
          stars: b.difficulty_rating,
          length: b.total_length,
        })),
      });
    }
    if (path === "/api/queue") {
      if (!known.has(Number(body.set_id))) return json({ error: "look the set up first" }, 400);
      for (const id of body.beatmaps as number[]) {
        state.queue.push({ id: id + 1000, path: `C:\\maps\\${id}.osu` });
      }
    }
    if (path === "/api/clear") state.queue = [];
    if (path === "/api/pause") state.paused = body.paused === true;
    return json({ ok: true });
  }) as unknown as typeof fetch;
  const clock = { now: 1_000_000 };
  const told: string[] = [];
  const statuses: (GamePlayData | null)[] = [];
  const config = OsuConfigSchema.parse({ mirror: "http://mirror.test", ...over });
  const player = new OsuPlayer({
    config,
    game: new TestMode("http://game.test", 1_000, fetcher),
    mirror: new Mirror(config.mirror, 1_000, fetcher),
    now: () => clock.now,
    tell: (s) => told.push(s),
    status: (s) => statuses.push(s),
  });
  /** The first map of the queue is played, `ms` into it. */
  const playing = (ms: number, live: object, phase = "playing") => {
    const item = state.now ?? state.queue.shift();
    state.now = {
      id: item?.id,
      path: item?.path,
      title: "raw",
      stars: 5.4,
      phase,
      length_ms: 90_000,
      game_ms: ms,
      live: { accuracy: null, combo: 0, max_combo: 0, miss: 0, ...live },
    };
  };
  const ended = (last: object) => {
    state.now = null;
    state.last = { no: Number(state.last?.no ?? 0) + 1, ...last };
  };
  return {
    player,
    state,
    calls,
    told,
    statuses,
    clock,
    playing,
    ended,
    cut: () => {
      down = true;
    },
  };
}

describe("which map a request means", () => {
  it("reads links and ids, and refuses other sites and modes", () => {
    expect(readMap("打這張 https://osu.ppy.sh/beatmapsets/12#osu/34 !")).toEqual({
      link: "https://osu.ppy.sh/beatmapsets/12#osu/34",
    });
    expect(readMap("https://osu.ppy.sh/s/12")).toEqual({
      link: "https://osu.ppy.sh/beatmapsets/12",
    });
    expect(readMap("34")).toEqual({ link: "https://osu.ppy.sh/beatmaps/34" });
    expect(readMap("夜に駆ける")).toEqual({ words: "夜に駆ける" });
    expect(() => readMap("https://evil.test/beatmaps/1")).toThrow("osu.ppy.sh");
    expect(() => readMap("https://osu.ppy.sh/beatmapsets/12#mania/34")).toThrow("standard");
  });

  it("a name gives a checked map first, at the difficulty nearest to the wanted one", async () => {
    const r = rig([
      set(1, "graveyard", [{ id: 10, stars: 5.5 }], "graveyard", 9999),
      set(2, "mania only", [{ id: 20, stars: 5.5, mode: 3 }]),
      set(3, "ranked", [
        { id: 30, stars: 2 },
        { id: 31, stars: 5.2 },
        { id: 32, stars: 12 },
      ]),
    ]);
    expect((await r.player.choose("song", null)).diff.id).toBe(31);
    expect((await r.player.choose("song", 1)).diff.id).toBe(30);
    // Too hard for her settings: the closest she can play.
    expect((await r.player.choose("song", 15)).diff.id).toBe(31);
  });

  it("without one she takes a recommended map she can play", async () => {
    const r = rig([
      set(3, "long", [{ id: 31, stars: 5.4, length: 900 }]),
      set(4, "fits", [{ id: 41, stars: 5.4 }]),
    ]);
    for (let i = 0; i < 5; i++) expect((await r.player.choose(null, null)).diff.id).toBe(41);
    expect((await r.player.find(null, null)).map((s) => s.id)).toEqual([4]);
  });

  it("a link keeps its difficulty, unless it is too long or too hard", async () => {
    const r = rig([
      set(3, "x", [
        { id: 30, stars: 2 },
        { id: 31, stars: 12 },
        { id: 32, stars: 5, length: 900 },
      ]),
    ]);
    expect((await r.player.choose("30", null)).diff.id).toBe(30);
    await expect(r.player.choose("31", null)).rejects.toThrow("太難或太長");
    await expect(r.player.choose("32", null)).rejects.toThrow("太難或太長");
    await expect(r.player.choose("99", null)).rejects.toThrow("no such map");
  });
});

describe("a play", () => {
  const sets = [set(3, "Song", [{ id: 31, stars: 5.4 }]), set(4, "Other", [{ id: 41, stars: 5 }])];

  it("tells her the start, a broken combo and the end, and shows how it goes", async () => {
    const r = rig(sets);
    expect(await r.player.add(await r.player.choose("31", null), MIA)).toBe(0);
    await expect.poll(() => r.state.queue.length).toBe(1);
    r.playing(0, {}, "importing");
    await r.player.poll();
    expect(r.told).toEqual([]);
    expect(r.statuses.at(-1)).toMatchObject({ title: "A - Song [v31]", phase: "loading" });
    r.playing(1_000, { combo: 2, accuracy: 1 });
    await r.player.poll();
    expect(r.told.at(-1)).toContain("Mia 點的");
    r.clock.now += 20_000;
    r.playing(20_000, { combo: 150, max_combo: 150, accuracy: 0.99 });
    await r.player.poll();
    expect(r.told).toHaveLength(1);
    r.clock.now += 1_000;
    r.playing(21_000, { combo: 0, max_combo: 150, accuracy: 0.98, miss: 1 });
    await r.player.poll();
    expect(r.told.at(-1)).toContain("斷了 150 連擊");
    r.ended({ accuracy: 0.9912, miss: 2 });
    await r.player.poll();
    expect(r.told.at(-1)).toBe("《A - Song [v31]》打完了:準度 99.12%,最高 150 連擊,2 個 miss。");
    expect(r.statuses.at(-1)).toBeNull();
  });

  it("the game's window is closed once, a while after the last map", async () => {
    const r = rig(sets);
    await r.player.add(await r.player.choose("31", null), ME);
    await expect.poll(() => r.state.queue.length).toBe(1);
    r.playing(1_000, {});
    await r.player.poll();
    expect(r.told.at(-1)).toContain("你自己選的");
    r.ended({ skipped: true });
    await r.player.poll();
    expect(r.told.at(-1)).toContain("沒打完");
    const closed = () => r.calls.filter((c) => c.path === "/api/restart_game").length;
    r.clock.now += 30_000;
    await r.player.poll();
    expect(closed()).toBe(0);
    r.clock.now += 31_000;
    await r.player.poll();
    await r.player.poll();
    expect(closed()).toBe(1);
    expect(r.player.active).toBe(false);
  });

  it("limits what waits, refuses the same map twice, and stop drops the queue", async () => {
    const r = rig(sets, { max_waiting_per_person: 1 });
    const first = await r.player.choose("31", null);
    await r.player.add(first, MIA);
    await expect(r.player.add(first, ME)).rejects.toThrow("已經在排隊");
    expect(r.player.full(MIA)).toContain("最多排 1 張");
    expect(r.player.full(ME)).toBeNull();
    await expect.poll(() => r.state.queue.length).toBe(1);
    expect(await r.player.stop(true)).toBeNull();
    expect(r.state.queue).toEqual([]);
    expect(r.player.waiting()).toEqual([]);
  });

  it("a queue left from an earlier run is not hers: it is cleared before her map", async () => {
    const r = rig(sets);
    r.state.paused = true;
    r.state.queue.push({ id: 1, path: "C:\\maps\\999.osu" });
    await r.player.add(await r.player.choose("31", null), ME);
    await expect.poll(() => r.state.queue.map((q) => q.path)).toEqual(["C:\\maps\\31.osu"]);
    expect(r.state.paused).toBe(false);
  });

  it("test mode going away ends the play", async () => {
    const r = rig(sets);
    await r.player.add(await r.player.choose("31", null), ME);
    await expect.poll(() => r.state.queue.length).toBe(1);
    r.playing(1_000, {});
    await r.player.poll();
    r.cut();
    for (let i = 0; i < 8; i++) await r.player.poll();
    expect(r.told.at(-1)).toContain("突然斷了");
    expect(r.statuses.at(-1)).toBeNull();
    expect(r.player.playing).toBeNull();
    await expect(r.player.choose("31", null)).rejects.toThrow("沒開");
  });
});

describe("what is worth a word", () => {
  const p = (combo: number, elapsed_ms = 10_000) => ({
    elapsed_ms,
    duration_ms: 100_000,
    accuracy: 0.98,
    combo,
    max_combo: combo,
    miss: 0,
  });

  it("keeps moments apart, says a milestone once, and otherwise how it goes", () => {
    const m = new Moments({ talk_every_s: 30, talk_gap_s: 12 }, 0);
    expect(m.see(p(310), 5_000)).toBeNull();
    // The milestone passed while it was too soon: not brought up late.
    expect(m.see(p(320), 13_000)).toBeNull();
    expect(m.see(p(505), 14_000)).toContain("500 連擊");
    expect(m.see(p(510), 40_000)).toBeNull();
    expect(m.see(p(520), 44_000)).toContain("你還在打");
    expect(m.see(p(530, 95_000), 80_000)).toBeNull();
  });
});
