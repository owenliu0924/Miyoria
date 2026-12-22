// Her side of osu!: which map a request means, whose turn it is, and what happens while one is
// played. The game itself is test mode's (client.ts); this asks it how it goes about once a second.

import { GAME_TITLE_MAX, type GamePlayData, safeName } from "@miyoria/types";
import {
  beatmapOf,
  type Diff,
  type MapSet,
  OsuError,
  type TestMode,
  type TestModeState,
} from "./client.js";
import type { OsuConfig } from "./config.js";
import type { Mirror } from "./mirror.js";
import { Moments, percent } from "./moments.js";

/** Failed polls in a row before a play counts as lost. */
const LOST_AFTER = 5;
/** The difficulties named beside the one she took. */
const MAX_OTHERS = 6;
const MAX_FOUND = 8;

export interface Choice {
  set: MapSet;
  diff: Diff;
}

export interface Asked {
  /** The person's key, for the limit of each; `null`: her own idea. */
  key: string | null;
  /** How she calls them. */
  name: string | null;
}

interface Waiting extends Asked {
  title: string;
  /** Test mode has it (the set is downloaded). */
  queued: boolean;
}

interface Playing {
  id: number;
  beatmap: number | null;
  title: string;
  stars: number | null;
  by: string | null;
  own: boolean;
  /** Set once the map runs. */
  moments: Moments | null;
  status: GamePlayData;
}

export interface OsuPlayerOptions {
  config: OsuConfig;
  game: TestMode;
  mirror: Mirror;
  now: () => number;
  /** What just happened, for her. */
  tell: (summary: string) => void;
  /** How the play goes; `null`: she stopped. */
  status: (play: GamePlayData | null) => void;
  /** A map's title may be shown and said. */
  allowed?: (title: string) => boolean;
}

export function titleOf(choice: Choice): string {
  const { set, diff } = choice;
  return safeName(`${set.artist} - ${set.title} [${diff.version}]`, GAME_TITLE_MAX - 1);
}

export function lengthOf(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Which map `text` names: an osu.ppy.sh link, a beatmap id, or words to search for. */
export function readMap(text: string): { link: string } | { words: string } {
  const t = text.trim();
  if (/^\d{1,10}$/.test(t)) return { link: `https://osu.ppy.sh/beatmaps/${t}` };
  const url = /https?:\/\/\S+/i.exec(t)?.[0];
  if (url === undefined) return { words: t };
  const parsed = URL.canParse(url) ? new URL(url) : null;
  const host = parsed?.hostname ?? "";
  const path = parsed?.pathname ?? "";
  if (host !== "osu.ppy.sh" || !/^\/(?:beatmapsets|beatmaps|b|s)\/\d+/.test(path)) {
    throw new OsuError("只看得懂 osu.ppy.sh 的圖譜連結");
  }
  const mode = /^#(taiko|fruits|mania)\b/.exec(parsed?.hash ?? "");
  if (mode) throw new OsuError("只會打 osu!(standard)的圖");
  return {
    link: `https://osu.ppy.sh${path.replace(/^\/s\//, "/beatmapsets/")}${parsed?.hash ?? ""}`,
  };
}

export class OsuPlayer {
  readonly #o: OsuPlayerOptions;
  readonly #waiting = new Map<number, Waiting>();
  #playing: Playing | null = null;
  #failures = 0;
  /** The number of the last result seen; a higher one belongs to the play that just ended. */
  #results: number | null = null;
  /** Since when nothing is played, while the game's window is open. */
  #idleSince: number | null = null;

  constructor(options: OsuPlayerOptions) {
    this.#o = options;
  }

  /** The map being played and how it goes. */
  get playing(): { title: string; by: string | null; status: GamePlayData } | null {
    return this.#playing;
  }

  waiting(): { title: string; name: string | null }[] {
    return [...this.#waiting.values()].map(({ title, name }) => ({ title, name }));
  }

  /** Something runs or is on its way, or its window is still open. */
  get active(): boolean {
    return this.#playing !== null || this.#waiting.size > 0 || this.#idleSince !== null;
  }

  // ---- choosing -----------------------------------------------------------------------------

  #fits(diff: Diff): boolean {
    const { max_stars, max_minutes } = this.#o.config;
    return diff.stars <= max_stars && diff.length <= max_minutes * 60;
  }

  #allowed(set: MapSet): boolean {
    return this.#o.allowed?.(`${set.artist} - ${set.title}`) ?? true;
  }

  /** The difficulty closest to `stars` she can play. */
  #closest(set: MapSet, stars: number): Diff | null {
    let best: Diff | null = null;
    for (const d of set.diffs) {
      if (!this.#fits(d)) continue;
      if (best === null || Math.abs(d.stars - stars) < Math.abs(best.stars - stars)) best = d;
    }
    return best;
  }

  /** The map a request means. */
  async choose(map: string | null, stars: number | null, signal?: AbortSignal): Promise<Choice> {
    const wanted = stars ?? this.#o.config.stars;
    const asked = map === null ? null : readMap(map);
    if (asked !== null && "words" in asked) {
      for (const set of await this.#o.mirror.search(asked.words, signal)) {
        const diff = this.#allowed(set) ? this.#closest(set, wanted) : null;
        if (diff !== null) return { set, diff };
      }
      throw new OsuError("找不到這首的圖(或都太難、太長)");
    }
    const link = asked?.link ?? (await this.#pick(wanted, signal));
    const { set, chosen } = await this.#o.game.set(link, signal);
    if (!this.#allowed(set)) throw new OsuError("這張圖的名字不適合播出來");
    const named = chosen === null ? null : (set.diffs.find((d) => d.id === chosen) ?? null);
    const diff = named ?? this.#closest(set, wanted);
    if (diff === null || !this.#fits(diff)) {
      const { max_stars, max_minutes } = this.#o.config;
      throw new OsuError(`這張太難或太長了(最多 ${max_stars} 星、${max_minutes} 分鐘)`);
    }
    return { set, diff };
  }

  /** One of the mirror's ranked maps around `stars`. */
  async #pick(stars: number, signal?: AbortSignal): Promise<string> {
    const maps = await this.#o.mirror.recommend(stars, 20, signal);
    const fit = maps.filter((d) => this.#fits(d));
    const map = fit[Math.floor(Math.random() * fit.length)];
    if (map === undefined) throw new OsuError("圖譜站沒有推薦適合的圖");
    return `https://osu.ppy.sh/beatmaps/${map.id}`;
  }

  /** Maps for a name, or ones the mirror recommends. */
  async find(words: string | null, stars: number | null, signal?: AbortSignal): Promise<MapSet[]> {
    if (words !== null) {
      const sets = await this.#o.mirror.search(words, signal);
      return sets.filter((s) => this.#allowed(s)).slice(0, MAX_FOUND);
    }
    const wanted = stars ?? this.#o.config.stars;
    const maps = await this.#o.mirror.recommend(wanted, 10, signal);
    const fit = maps.filter((d) => this.#fits(d)).slice(0, 4);
    const sets = await Promise.all(
      fit.map(({ id }) =>
        this.#o.game.set(`https://osu.ppy.sh/beatmaps/${id}`, signal).then(
          (r) => r.set,
          () => null,
        ),
      ),
    );
    return sets.filter((s): s is MapSet => s !== null && this.#allowed(s));
  }

  // ---- the queue ----------------------------------------------------------------------------

  /** Why another map of `asked` cannot wait now; `null`: it can. */
  full(asked: Asked): string | null {
    const { max_waiting, max_waiting_per_person: each } = this.#o.config;
    if (this.#waiting.size >= max_waiting) return "排隊的圖已經滿了,打掉幾張再點";
    if (asked.key === null) return null;
    const mine = [...this.#waiting.values()].filter((w) => w.key === asked.key).length;
    return mine >= each ? `一個人最多排 ${each} 張` : null;
  }

  /**
   * Puts a chosen map in line and returns how many are before it. The download takes a while, so
   * it goes on by itself; a failure is told to her.
   */
  async add(choice: Choice, asked: Asked): Promise<number> {
    const id = choice.diff.id;
    if (this.#waiting.has(id) || this.#playing?.beatmap === id) {
      throw new OsuError("這張已經在排隊或正在打了");
    }
    const state = await this.#o.game.state();
    const before = this.#waiting.size + (this.#playing === null ? 0 : 1);
    this.#waiting.set(id, { ...asked, title: titleOf(choice), queued: false });
    void this.#queue(choice, state);
    return before;
  }

  async #queue(choice: Choice, state: TestModeState): Promise<void> {
    const id = choice.diff.id;
    const { game } = this.#o;
    try {
      // What is left of an earlier run waits for someone to press resume: it is not hers to play.
      if (state.paused && state.now === null) {
        await game.clear();
        await game.resume();
      }
      // Test mode only queues sets it looked up itself. A link, as a bare number is a difficulty.
      await game.set(`https://osu.ppy.sh/beatmapsets/${choice.set.id}`);
      // She changed her mind meanwhile.
      if (!this.#waiting.has(id)) return;
      await game.queue(choice.set.id, id);
      const waiting = this.#waiting.get(id);
      if (waiting) waiting.queued = true;
      else if (this.#playing?.beatmap !== id) await game.clear();
    } catch (error) {
      if (!this.#waiting.delete(id)) return;
      const why = error instanceof OsuError ? error.message : "出了問題";
      this.#o.tell(`《${titleOf(choice)}》沒辦法打:${why}。`);
    }
  }

  /** Stops the map being played, and with `all` drops the waiting ones too. Returns what stopped. */
  async stop(all: boolean): Promise<string | null> {
    const title = this.#playing?.title ?? null;
    if (all) {
      this.#waiting.clear();
      await this.#o.game.clear();
    }
    if (title !== null) await this.#o.game.skip();
    return title;
  }

  // ---- following a play ---------------------------------------------------------------------

  async poll(signal?: AbortSignal): Promise<void> {
    let state: TestModeState;
    try {
      state = await this.#o.game.state(signal);
    } catch {
      this.#failures += 1;
      if (this.#failures === LOST_AFTER) this.#lost();
      return;
    }
    this.#failures = 0;
    this.#follow(state);
    await this.#closeWhenIdle(state);
  }

  #lost(): void {
    if (this.#playing !== null) {
      this.#o.tell(`osu! 突然斷了,《${this.#playing.title}》沒打完。`);
      this.#playing = null;
      this.#o.status(null);
    } else if (this.#waiting.size > 0) {
      this.#o.tell("osu! 的程式斷了,排隊的圖都不算了。");
    }
    this.#waiting.clear();
    this.#idleSince = null;
  }

  #follow(state: TestModeState): void {
    const { now: item, last } = state;
    if (this.#playing !== null && item?.id !== this.#playing.id) {
      this.#ended(this.#playing, last !== null && last.no !== this.#results ? last : null);
      this.#playing = null;
      if (item === null) this.#o.status(null);
    }
    this.#results = last?.no ?? null;
    if (item === null) {
      // Test mode dropped it (someone cleared its queue on its page).
      const there = new Set(state.queue.map((q) => beatmapOf(q.path)));
      for (const [id, w] of this.#waiting) if (w.queued && !there.has(id)) this.#waiting.delete(id);
      return;
    }
    this.#playing ??= this.#begun(item);
    this.#progress(this.#playing, item);
  }

  #begun(item: NonNullable<TestModeState["now"]>): Playing {
    const beatmap = beatmapOf(item.path);
    const asked = beatmap === null ? undefined : this.#waiting.get(beatmap);
    if (beatmap !== null) this.#waiting.delete(beatmap);
    const title = asked?.title ?? safeName(item.title, GAME_TITLE_MAX - 1);
    const stars = item.stars ?? null;
    return {
      id: item.id,
      beatmap,
      title,
      stars,
      by: asked?.name ?? null,
      own: asked !== undefined && asked.key === null,
      moments: null,
      status: {
        title,
        stars,
        phase: "loading",
        elapsed_ms: 0,
        duration_ms: null,
        accuracy: null,
        combo: 0,
        max_combo: 0,
        miss: 0,
      },
    };
  }

  #progress(playing: Playing, item: NonNullable<TestModeState["now"]>): void {
    const { live } = item;
    // The clock is the map's: with DT it runs faster than the room's.
    const rate = item.rate ?? 1;
    const length = item.length_ms ?? null;
    const runs = item.phase === "playing";
    playing.status = {
      ...playing.status,
      phase: runs ? "playing" : "loading",
      elapsed_ms: Math.max(0, (item.game_ms ?? 0) / rate),
      duration_ms: length === null || length <= 0 ? null : length / rate,
      ...(live
        ? {
            accuracy: live.accuracy,
            combo: live.combo,
            max_combo: live.max_combo,
            miss: live.miss,
          }
        : {}),
    };
    this.#o.status(playing.status);
    if (!runs) return;
    const now = this.#o.now();
    if (playing.moments === null) {
      playing.moments = new Moments(this.#o.config, now);
      this.#o.tell(this.#opening(playing));
      return;
    }
    const moment = playing.moments.see(playing.status, now);
    if (moment !== null) this.#o.tell(moment);
  }

  #opening({ title, stars, by, own, status }: Playing): string {
    const facts = [
      ...(stars === null ? [] : [`${stars.toFixed(1)} 星`]),
      ...(status.duration_ms === null ? [] : [lengthOf(status.duration_ms / 1000)]),
    ];
    const whose = by !== null ? `${by} 點的` : own ? "你自己選的" : "";
    const about = [...facts, whose].filter((s) => s !== "").join(",");
    return `你開始打 osu! 了:《${title}》${about === "" ? "" : `(${about})`}。邊打邊跟大家聊。`;
  }

  #ended(playing: Playing, last: TestModeState["last"]): void {
    const { title, status } = playing;
    if (last?.skipped) {
      this.#o.tell(`《${title}》停了,沒打完。`);
    } else if (last === null || last.error || last.accuracy == null) {
      this.#o.tell(`《${title}》沒打完,遊戲出了問題。`);
    } else {
      const miss = last.miss ?? status.miss;
      this.#o.tell(
        `《${title}》打完了:準度 ${percent(last.accuracy)},最高 ${status.max_combo} 連擊,${miss === 0 ? "沒有 miss" : `${miss} 個 miss`}。`,
      );
    }
  }

  /** The game covers the whole screen, so its window goes when nothing is left to play. */
  async #closeWhenIdle(state: TestModeState): Promise<void> {
    if (state.now !== null || this.#waiting.size > 0 || state.queue.length > 0) {
      this.#idleSince = state.now === null ? this.#idleSince : 0;
      return;
    }
    if (this.#idleSince === null) return;
    const now = this.#o.now();
    if (this.#idleSince === 0) this.#idleSince = now;
    const wait = this.#o.config.close_after_s * 1000;
    if (wait === 0) this.#idleSince = null;
    else if (now - this.#idleSince >= wait) {
      this.#idleSince = null;
      await this.#o.game.closeGame().catch(() => {});
    }
  }
}

/** One line of a set for her: what to pass to `osu_play`, and how hard it is. */
export function setLine(set: MapSet): string {
  const diffs = set.diffs
    .slice(-MAX_OTHERS)
    .map((d) => `${d.id}=${d.stars.toFixed(1)}星`)
    .join("、");
  const length = lengthOf(set.diffs.at(-1)?.length ?? 0);
  return `${safeName(`${set.artist} - ${set.title}`, 80)}(${length}):${diffs}`;
}
