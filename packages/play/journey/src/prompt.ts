import type { PromptContributor, PromptSection } from "@miyoria/types";
import type { JourneyService } from "./service.js";

export const PROMPT_KEY = "journey";

/** Prompt section `journey`: where she really is, what is behind her and what is in her house. */
export class JourneyPrompt implements PromptContributor {
  readonly key = PROMPT_KEY;

  constructor(private readonly journey: Pick<JourneyService, "facts">) {}

  async contribute(): Promise<PromptSection[]> {
    const body = [
      "你住在一片很大的雪地中間的小木屋,有空的時候會出去走走。下面是真的:",
      ...this.journey.facts(),
      "有人問你在哪、碰到什麼,就照這個說;這裡沒有的地方、東西、人和距離都還不知道,可以猜,但要說是猜的。東西是送的,想到可以用、可以提。",
    ].join("\n");
    return [{ key: PROMPT_KEY, title: "你在哪裡", body, order: 46 }];
  }
}
