// The draw of a picture card as pure functions: how likely each number of stars is, with the
// guarantees, and what the public odds say of it. The odds are read from the same function the draw
// uses, so they cannot say anything else.
//
// Four stars that nobody can get (no approved picture has them) go to three, and their guarantee
// waits until there is one. Five stars are always there: their picture is drawn afterwards.

import type { Random } from "./draw.js";

export type Stars = 3 | 4 | 5;
export const STARS: readonly Stars[] = [3, 4, 5];

export interface StarRules {
  weights: { s3: number; s4: number; s5: number };
  /** Within this many draws one has four stars or more. */
  guarantee4: number;
  /** Within this many draws one has five. */
  guarantee5: number;
}

/** Draws in a row without four stars or better, and without five. */
export interface Luck {
  since4: number;
  since5: number;
}

export const NO_LUCK: Luck = { since4: 0, since5: 0 };

/** The chance of each number of stars for the next draw, summing to 1. */
export function starChances(rules: StarRules, has4: boolean, luck: Luck): Record<Stars, number> {
  const { s3, s4, s5 } = rules.weights;
  if (luck.since5 + 1 >= rules.guarantee5) return { 3: 0, 4: 0, 5: 1 };
  if (has4 && luck.since4 + 1 >= rules.guarantee4 && s4 + s5 > 0) {
    return { 3: 0, 4: s4 / (s4 + s5), 5: s5 / (s4 + s5) };
  }
  const all = s3 + s4 + s5;
  return has4
    ? { 3: s3 / all, 4: s4 / all, 5: s5 / all }
    : { 3: (s3 + s4) / all, 4: 0, 5: s5 / all };
}

export function drawStars(chances: Record<Stars, number>, random: Random): Stars {
  let x = random();
  for (const stars of STARS) {
    if (chances[stars] <= 0) continue;
    x -= chances[stars];
    if (x < 0) return stars;
  }
  // Rounding left a crumb: the last one that can come.
  return chances[5] > 0 ? 5 : chances[4] > 0 ? 4 : 3;
}

export function nextLuck(luck: Luck, stars: Stars): Luck {
  return {
    since4: stars >= 4 ? 0 : luck.since4 + 1,
    since5: stars === 5 ? 0 : luck.since5 + 1,
  };
}

/** The most draws left until a guarantee; 1: the next one. */
export const drawsLeft = (within: number, since: number): number => Math.max(within - since, 1);

/**
 * `values` (percentages summing to 100) at two decimals summing to exactly 100.00: each rounded
 * down to a hundredth, the hundredths left given to the largest remainders.
 */
export function shownPercents(values: readonly number[]): string[] {
  const total = values.reduce((sum, v) => sum + v, 0);
  if (values.length === 0 || total <= 0) return values.map(() => "0.00");
  const scaled = values.map((v) => (v / total) * 10_000);
  const floors = scaled.map((v) => Math.floor(v + 1e-9));
  let left = 10_000 - floors.reduce((sum, v) => sum + v, 0);
  const order = scaled
    .map((v, i) => [v - (floors[i] as number), i] as const)
    .sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    floors[i] = (floors[i] as number) + 1;
    left -= 1;
  }
  return floors.map((h) => (h / 100).toFixed(2));
}

export interface StarOdds {
  stars: Stars;
  /** Exact, 0 to 100. */
  percent: number;
  /** Two decimals; a list adds up to 100.00. */
  shown: string;
}

/** `chances` as a list to print. */
export function starOdds(chances: Record<Stars, number>): StarOdds[] {
  const percents = STARS.map((s) => chances[s] * 100);
  const shown = shownPercents(percents);
  return STARS.map((stars, i) => ({
    stars,
    percent: percents[i] as number,
    shown: shown[i] as string,
  }));
}
