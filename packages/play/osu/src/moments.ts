// What of a play is worth a word: its start and end, a long combo, losing one, and otherwise how it
// goes every so often. The words are hers; this only says what happened.

import type { OsuConfig } from "./config.js";

const COMBOS = [300, 500, 1000, 1500, 2000, 3000];
/** A combo this long is missed when it breaks. */
const LONG_COMBO = 100;
/** Near the end the result comes soon enough. */
const NEARLY_DONE = 0.9;

export interface Progress {
  elapsed_ms: number;
  duration_ms: number | null;
  accuracy: number | null;
  combo: number;
  max_combo: number;
  miss: number;
}

export function percent(accuracy: number | null): string {
  return accuracy === null ? "還沒算出來" : `${(accuracy * 100).toFixed(2)}%`;
}

export class Moments {
  #last: number;
  #combo = 0;
  #reached = 0;

  constructor(
    private readonly config: Pick<OsuConfig, "talk_every_s" | "talk_gap_s">,
    now: number,
  ) {
    this.#last = now;
  }

  /** What just happened, as she would notice it; `null`: nothing worth a word. */
  see(p: Progress, now: number): string | null {
    const before = this.#combo;
    this.#combo = p.combo;
    const reached = COMBOS.filter((c) => p.combo >= c).at(-1) ?? 0;
    const milestone = reached > this.#reached;
    // Counted even when it is not said, so it is not brought up late.
    this.#reached = Math.max(this.#reached, reached);
    const quiet = now - this.#last;
    if (quiet < this.config.talk_gap_s * 1000) return null;
    const text = this.#text(p, before, milestone ? reached : 0, quiet);
    if (text !== null) this.#last = now;
    return text;
  }

  #text(p: Progress, before: number, milestone: number, quiet: number): string | null {
    if (before >= LONG_COMBO && p.combo < before) {
      return `你剛剛斷了 ${before} 連擊,目前一共 ${p.miss} 個 miss,準度 ${percent(p.accuracy)}。`;
    }
    if (milestone > 0) return `你打到 ${milestone} 連擊了,準度 ${percent(p.accuracy)}。`;
    if (quiet < this.config.talk_every_s * 1000) return null;
    const done = p.duration_ms === null ? 0 : p.elapsed_ms / p.duration_ms;
    if (done >= NEARLY_DONE) return null;
    return `你還在打,打到 ${Math.round(done * 100)}%:準度 ${percent(p.accuracy)},現在 ${p.combo} 連擊,${p.miss} 個 miss。`;
  }
}
