// The port her words and choices on the road come through (`JourneyWriterKey`, the api's to provide:
// it has her voice and the checks a public text passes). A failure is thrown; the journey then takes
// its default, never a dice.

import { serviceKey } from "@miyoria/types";
import type { Find } from "./world.js";

/** What she may decide now. */
export type Choice = "stay" | "walk" | "north" | "on" | "home";

export interface Told {
  /** What is so, as lines: where she is, what is behind her, what she carries. */
  facts: readonly string[];
  /** What is wrong with a line of hers (`check.ts`). */
  problems(text: string): string[];
  signal: AbortSignal;
}

export interface JourneyWriter {
  /** `km`: how far out a short walk goes. */
  decide(
    asked: Omit<Told, "problems"> & { may: readonly Choice[] },
  ): Promise<{ choice: Choice; km: number | null }>;
  /** What she did and said at `find`. */
  atFind(asked: Told & { find: Find }): Promise<string>;
  /** Her good night, which is the day's diary line too. */
  goodNight(asked: Told & { km: number; finds: readonly Find[] }): Promise<string>;
  /** Presents she kept that are in her house too, by name; must be quick. */
  presents(): Promise<string[]>;
}

export const JourneyWriterKey = serviceKey<JourneyWriter>("JourneyWriter");
