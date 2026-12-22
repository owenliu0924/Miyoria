// Where she is: over random days of interruptions a walk carried on in one step ends where a walk
// carried on in hundreds does, distance never jumps or beats her speed, and finds come once, in order.

import { describe, expect, it } from "vitest";
import { JourneyConfigSchema } from "../src/config.js";
import {
  type Advanced,
  advance,
  atHome,
  awake,
  type Busy,
  DAY_MS,
  dayOf,
  dayStart,
  position,
  setOut,
  turnBack,
  type Walk,
} from "../src/walk.js";
import { END_KM, FINDS, FOREST_KM } from "../src/world.js";

const R = JourneyConfigSchema.parse({});
const HOUR = 3_600_000;
const MINUTE = 60_000;
/** 11:00 of her day. */
const T0 = dayStart(Date.UTC(2026, 11, 22, 8), R);
const NONE: ReadonlySet<string> = new Set();

/** Numbers in [0, 1) from a seed (mulberry32). */
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

interface Change {
  at: number;
  busy: Busy | null;
}

/** Five days, with something holding her every now and then. */
function days(next: () => number): Change[] {
  const out: Change[] = [];
  let at = T0;
  let busy: Busy | null = null;
  while (at < T0 + 5 * DAY_MS) {
    at += Math.round((busy === null ? 6 : 2) * HOUR * next()) + 1;
    busy = busy !== null ? null : next() < 0.5 ? "talking" : "live";
    out.push({ at, busy });
  }
  return out;
}

/** Carries `from` over `changes`, stopping at `stops` in between. */
function run(from: Walk, changes: readonly Change[], stops: readonly number[] = []) {
  const found = new Set<string>();
  const total = { finds: [] as Advanced["finds"], ended: [] as Advanced["ended"], km: 0 };
  const seen: Walk[] = [from];
  const all = [...changes, ...stops.map((at) => ({ at, busy: undefined }))];
  let w = from;
  for (const { at, busy } of all.sort((a, b) => a.at - b.at)) {
    const step = advance(w, found, at, R);
    for (const f of step.finds) found.add(f.id);
    total.finds.push(...step.finds);
    total.ended.push(...step.ended);
    for (const km of step.walked.values()) total.km += km;
    w = busy === undefined ? step.walk : { ...step.walk, busy };
    seen.push(w);
  }
  return { walk: w, seen, ...total };
}

const north = (at = T0) => setOut(atHome(at, 1), "north") as Walk;
const near = (a: readonly { at: number }[], b: readonly { at: number }[]) => {
  expect(a).toHaveLength(b.length);
  for (const [i, x] of a.entries()) expect(Math.abs(x.at - (b[i]?.at ?? 0))).toBeLessThan(2_000);
};

describe("a walk over random interruptions", () => {
  for (let seed = 1; seed <= 60; seed++) {
    it(`is the same in one step or in many, seed ${seed}`, () => {
      const next = random(seed);
      const changes = days(next);
      const stops = Array.from({ length: 300 }, () => T0 + Math.round(next() * 5 * DAY_MS));
      const from = seed % 2 === 0 ? north() : (setOut(atHome(T0, 1), "walk", 6 * next()) as Walk);
      const coarse = run(from, changes);
      const fine = run(from, changes, stops);

      expect(Math.abs(fine.walk.km - coarse.walk.km)).toBeLessThan(0.01);
      expect(fine.walk).toMatchObject({ kind: coarse.walk.kind, heading: coarse.walk.heading });
      expect(fine.finds.map((f) => f.id)).toEqual(coarse.finds.map((f) => f.id));
      near(fine.finds, coarse.finds);
      near(fine.ended, coarse.ended);
      expect(Math.abs(fine.km - coarse.km)).toBeLessThan(0.01);

      // Never faster than her feet, and not at all while something holds her.
      for (const [i, w] of fine.seen.entries()) {
        const before = fine.seen[i - 1];
        if (before === undefined) continue;
        const far = Math.abs(w.km - before.km);
        const free = before.busy === null ? w.at - before.at : 0;
        expect(far).toBeLessThanOrEqual((R.km_per_hour * free) / HOUR + 1e-6);
      }
      const kms = fine.finds.map((f) => FINDS.find((x) => x.id === f.id)?.km ?? 0);
      expect(kms).toEqual([...kms].sort((a, b) => a - b));
      expect(new Set(fine.finds.map((f) => f.id)).size).toBe(fine.finds.length);
      expect(kms).toEqual(FINDS.slice(0, kms.length).map((f) => f.km));
    });
  }
});

describe("a day out", () => {
  it("turns a short walk back in time for bed, and never sleeps outside on one", () => {
    const from = setOut(atHome(T0 + 10 * HOUR, 1), "walk", 6) as Walk;
    const { walk, ended, walked } = advance(from, NONE, T0 + 13 * HOUR, R);
    expect(walk).toMatchObject({ km: 0, kind: null, trip: 2 });
    expect(ended[0]?.at).toBeLessThanOrEqual(T0 + 12 * HOUR + 2_000);
    expect([...walked.values()][0]).toBeCloseTo(6, 1);
  });

  it("sleeps where she is on the way north and goes on in the morning", () => {
    const night = advance(north(), NONE, T0 + 15 * HOUR, R).walk;
    expect(position(night, NONE, R, FOREST_KM)).toMatchObject({
      walking: false,
      sleeping: true,
      pause: "night",
      next_km: null,
    });
    const morning = advance(night, NONE, T0 + 23 * HOUR + 59 * MINUTE, R).walk;
    expect(morning.km).toBe(night.km);
    expect(advance(morning, NONE, T0 + 25 * HOUR, R).walk.km).toBeGreaterThan(night.km + 2);
  });

  it("stops at the end of the known world, and is home a day after turning back", () => {
    const end = advance(north(), NONE, T0 + 9 * DAY_MS, R);
    expect(end.walk).toMatchObject({ km: END_KM, heading: null });
    expect(end.finds.map((f) => f.id)).toEqual(FINDS.map((f) => f.id));
    const back = turnBack(end.walk) as Walk;
    const almost = advance(back, NONE, end.walk.at + DAY_MS - 1, R).walk;
    expect(almost.kind).toBe("north");
    expect(advance(back, NONE, end.walk.at + DAY_MS, R)).toMatchObject({
      walk: { km: 0, kind: null, trip: 2 },
      ended: [{ trip: 1, at: end.walk.at + DAY_MS }],
    });
    expect(turnBack(almost)).toBeNull();
    expect(setOut(almost, "walk")).toBeNull();
  });

  it("rests at a find", () => {
    const at4 = T0 + (4 / 3) * HOUR;
    const { walk, finds } = advance(north(), NONE, at4 + 5 * MINUTE, R);
    expect(finds).toEqual([{ id: "pole", at: at4 }]);
    expect(position(walk, new Set(["pole"]), R, FOREST_KM)).toMatchObject({
      km: 4,
      walking: false,
      pause: "resting",
    });
  });
});

describe("where the page shows her", () => {
  it("is right when the page adds up from `at`, up to `next_km`, and jumps nowhere", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const next = random(seed);
      let w = seed % 2 === 0 ? north() : (setOut(atHome(T0, 1), "walk", 5) as Walk);
      const found = new Set<string>();
      for (let i = 0; i < 300; i++) {
        const p = position(w, found, R, FOREST_KM);
        const step = advance(w, found, w.at + Math.round(next() * 5 * MINUTE), R);
        if (p.walking) {
          const sign = p.heading === "home" ? -1 : 1;
          const shown = p.km + (sign * R.km_per_hour * (w.at - p.at)) / HOUR;
          expect(Math.abs(shown - w.km)).toBeLessThan(0.001);
          const until = p.next_km ?? Number.NaN;
          expect(Math.abs(until - w.km)).toBeLessThanOrEqual(0.51);
          expect(sign * (until - w.km)).toBeGreaterThanOrEqual(-0.006);
        } else expect(p.next_km).toBeNull();
        for (const f of step.finds) found.add(f.id);
        w = step.walk;
      }
    }
  });

  it("turns her day when she gets up", () => {
    expect(dayOf(T0 - 1, R)).not.toBe(dayOf(T0, R));
    expect(awake(T0 - 1, R)).toBe(false);
    expect(awake(T0, R)).toBe(true);
    expect(awake(T0 + 12 * HOUR, R)).toBe(false);
  });
});
