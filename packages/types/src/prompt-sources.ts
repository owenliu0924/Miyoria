// What the main line's prompt reads from modules it does not depend on (docs/archive/design/v4-plan.md
// §4.1): the index of her skills. The module provides its key next to its own service, so the agent
// never imports the package.

import { serviceKey } from "./service-key.js";

/** Her skills as the prompt shows them. Provided by the `skills` module (its `SkillStore`). */
export interface SkillIndex {
  /**
   * Names and one-line descriptions, never the bodies, at most about `maxChars` characters and
   * already inside a data block (she wrote them, but they may echo what others said); `""` when
   * she has none.
   */
  index(maxChars?: number): Promise<string>;
}

export const SkillIndexKey = serviceKey<SkillIndex>("SkillIndex");
