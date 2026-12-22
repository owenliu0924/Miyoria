// `attention_key` (docs/archive/design/v3-architecture.md §6, §8): the content key of a thing that
// happened, so saying it again in other words is still the same thing (`Impulse.attention`, the V3
// fact layer).

/** Letters of a free line in its own key. */
const KEY_LETTERS = 24;

/** Letters and digits only, lower case (CJK kept). */
export function keyLetters(text: string): string {
  return [...text.toLowerCase()].filter((c) => /[\p{L}\p{N}]/u.test(c)).join("");
}

function bigrams(text: string): Set<string> {
  const chars = [...keyLetters(text)];
  const out = new Set<string>();
  for (let i = 0; i + 1 < chars.length; i++) out.add(`${chars[i]}${chars[i + 1]}`);
  return out;
}

/**
 * Whether two short lines are about the same thing: at least 3 shared character bigrams covering
 * at least 40% of the shorter one (the rule of `mind/selfstart.ts`).
 */
export function similarLines(a: string, b: string): boolean {
  const x = bigrams(a);
  const y = bigrams(b);
  if (x.size === 0 || y.size === 0) return false;
  let shared = 0;
  for (const g of x) if (y.has(g)) shared++;
  return shared >= 3 && shared / Math.min(x.size, y.size) >= 0.4;
}

/** The key of a topic she came up with herself (§8: `topic:<normalized>`). */
export function topicKey(text: string): string {
  return `topic:${[...keyLetters(text)].slice(0, KEY_LETTERS).join("")}`;
}
