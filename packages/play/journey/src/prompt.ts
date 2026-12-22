import type { PromptContributor, PromptSection } from "@miyoria/types";
import type { JourneyService } from "./service.js";

export const PROMPT_KEY = "journey";
/** Her presents are read again after this. */
const PRESENTS_MS = 5 * 60_000;

/** Prompt section `journey`: where she really is, what is behind her and what is in her house. */
export class JourneyPrompt implements PromptContributor {
  readonly key = PROMPT_KEY;
  #presents: { at: number; names: string[] } | null = null;

  constructor(
    private readonly journey: Pick<JourneyService, "facts">,
    private readonly presents: () => Promise<string[]>,
    private readonly now: () => number,
  ) {}

  async contribute(): Promise<PromptSection[]> {
    if (this.#presents === null || this.now() - this.#presents.at > PRESENTS_MS) {
      const names = await this.presents().catch(() => []);
      this.#presents = { at: this.now(), names };
    }
    const body = [
      "你住在一片很大的雪地中間的小木屋,有空的時候會出去走走。下面是真的:",
      ...this.journey.facts(this.#presents.names),
      "有人問你在哪、碰到什麼,就照這個說;這裡沒有的地方、東西、人和距離都還不知道,可以猜,但要說是猜的。東西是送的,想到可以用、可以提。",
    ].join("\n");
    return [{ key: PROMPT_KEY, title: "你在哪裡", body, order: 46 }];
  }
}
