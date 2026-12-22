import type { PromptContributor, PromptSection } from "@miyoria/types";
import { percent } from "./moments.js";
import { lengthOf, type OsuPlayer } from "./player.js";

export const PROMPT_KEY = "osu";

/** Prompt section `osu`: the map she plays, how it goes and what waits, while there is any. */
export class OsuPrompt implements PromptContributor {
  readonly key = PROMPT_KEY;

  constructor(private readonly player: OsuPlayer) {}

  async contribute(): Promise<PromptSection[]> {
    const { playing } = this.player;
    const waiting = this.player.waiting();
    if (playing === null && waiting.length === 0) return [];
    const lines: string[] = [];
    if (playing !== null) {
      const s = playing.status;
      const whose = playing.by === null ? "" : `(${playing.by} 點的)`;
      lines.push(
        s.phase === "loading"
          ? `馬上要打:《${playing.title}》${whose}`
          : `你正在打:《${playing.title}》${whose},${lengthOf(s.elapsed_ms / 1000)}${s.duration_ms === null ? "" : ` / ${lengthOf(s.duration_ms / 1000)}`},準度 ${percent(s.accuracy)},${s.combo} 連擊(最高 ${s.max_combo}),${s.miss} 個 miss。`,
        "手在打,嘴巴照常講話:短短地說,別念數字給大家聽。",
      );
    }
    for (const w of waiting) {
      lines.push(`排隊中:《${w.title}》${w.name === null ? "" : `(${w.name} 點的)`}`);
    }
    return [{ key: PROMPT_KEY, title: "你的 osu!", body: lines.join("\n"), order: 47 }];
  }
}
