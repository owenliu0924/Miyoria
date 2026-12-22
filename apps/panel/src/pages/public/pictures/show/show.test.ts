// The order of a show, where "skip" goes, and that its light never flashes.

import { describe, expect, it } from "vitest";
import type { CardPicture, DrawnPictures } from "@miyoria/contracts/api";
import { inOrder, skipFrom, stepsOf } from "./steps";
import { cardAt, cardTimes, fallAt, fallSeconds, frameAt, PICK_UP_SECONDS, pickUpAt, type Stars } from "./timeline";

const picture = (id: string, stars: 3 | 4 | 5): CardPicture => ({ id, stars, title: id, kind: "daily", number: 1, happened_at: null, face_x: 0.5, face_y: 0.35 });
const drawn = (stars: (3 | 4 | 5)[]): DrawnPictures =>
  ({ cards: stars.map((n, i) => ({ serial: `s${i}`, stars: n, picture: n === 5 ? null : picture(`p${i}`, n), is_new: false })) }) as unknown as DrawnPictures;

describe("a show", () => {
  it("brings better cards later, and those alike in the order they came", () => {
    expect(inOrder(drawn([4, 3, 5, 3, 4]).cards).map((c) => c.serial)).toEqual(["s1", "s3", "s0", "s4", "s2"]);
  });

  it("ends one card with the card, one five-star with the wait, and ten with all of them", () => {
    const at = (stars: (3 | 4 | 5)[]) => stepsOf(drawn(stars)).map((s) => s.at);
    expect(at([3])).toEqual(["fall", "card"]);
    expect(at([5])).toEqual(["fall", "pick", "wait"]);
    expect(at([5, 3, 4])).toEqual(["fall", "card", "card", "pick", "wait", "result"]);
  });

  it("skips to the five-star card ahead, never past it, and else to the end", () => {
    const steps = stepsOf(drawn([3, 5, 3, 5, 4]));
    const five = steps.findIndex((s) => s.at === "pick");
    for (let i = 0; i < five; i++) expect(skipFrom(steps, i)).toBe(five);
    expect(steps[skipFrom(steps, five)]?.at).toBe("result");
    const plain = stepsOf(drawn([3, 3, 4]));
    expect(plain[skipFrom(plain, 0)]?.at).toBe("result");
    expect(skipFrom(stepsOf(drawn([4])), 0)).toBe(1);
  });
});

describe("the light", () => {
  /** How often what `value` says rises and falls by a good part of its range, most in any second. */
  function flashes(value: (t: number) => number, seconds: number): number {
    const all = Array.from({ length: Math.ceil(seconds * 60) }, (_, i) => value(i / 60));
    const least = 0.1 * Math.max(...all, 1);
    const drops: number[] = [];
    let high = all[0] as number;
    let low = high;
    all.forEach((v, i) => {
      if (v > low + least) high = Math.max(v, high);
      if (v < high - least) {
        if (high > low + least || drops.length === 0) drops.push(i / 60);
        low = v;
        high = v;
      }
      low = Math.min(low, v);
    });
    return Math.max(0, ...drops.map((t) => drops.filter((u) => u >= t && u < t + 1).length));
  }

  it("never flashes more than three times a second, however good the draw is", () => {
    for (const stars of [[3], [4], [5], [3, 3, 4, 3, 3, 3, 4, 3, 3, 5]] as Stars[][]) {
      for (const seed of [0.1, 0.3, 0.5, 0.9]) {
        const fall = { stars, seed };
        const sum = (s: ReturnType<typeof fallAt>) => s.stars[0]?.light ?? 0;
        expect(flashes((t) => sum(fallAt(t, fall, 0.46)), fallSeconds(stars))).toBeLessThanOrEqual(3);
        expect(flashes((t) => sum(pickUpAt(t, fall, 0.46)), PICK_UP_SECONDS)).toBeLessThanOrEqual(3);
      }
    }
  });

  it("says the stars within three to five seconds, and gold only for five", () => {
    for (const best of [3, 4, 5] as const) {
      expect(fallSeconds([3, best])).toBeGreaterThan(3);
      expect(fallSeconds([3, best])).toBeLessThan(5);
      for (const seed of [0.1, 0.5, 0.9]) {
        const [r, , b] = fallAt(fallSeconds([best]), { stars: [best], seed }, 0.5).stars[0]?.colour ?? [0, 0, 0];
        expect(r > b).toBe(best === 5);
      }
    }
  });
});

describe("a card coming", () => {
  it("fills the screen, never shows past the picture, and ends in its card", () => {
    for (const [w, h] of [
      [390, 844],
      [1440, 900],
    ] as const) {
      for (const stars of [3, 4, 5] as const) {
        const { settle } = cardTimes(stars);
        expect(frameAt(cardAt(0, stars), w, h, { x: 0.5, y: 0.35 }).box).toEqual({ x: 0, y: 0, w, h });
        for (let t = 0; t <= settle; t += 0.05) {
          const { part } = frameAt(cardAt(t, stars), w, h, { x: 0.9, y: 0.1 });
          expect(part.x).toBeGreaterThanOrEqual(0);
          expect(part.y).toBeGreaterThanOrEqual(0);
          expect(part.x + part.w).toBeLessThanOrEqual(1.0001);
          expect(part.y + part.h).toBeLessThanOrEqual(1.0001);
        }
        const { box, part } = frameAt(cardAt(settle, stars), w, h, { x: 0.9, y: 0.1 });
        expect(box.h / box.w).toBeCloseTo(7 / 5);
        expect(part).toMatchObject({ x: 0, y: 0 });
      }
    }
  });
});
