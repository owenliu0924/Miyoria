import { describe, expect, it } from "vitest";
import type { Journey } from "@miyoria/contracts/api";
import { journeyDemo } from "./demo";
import { askAgainIn, dayLabel, doingLine, foundLine, journeyLine, mapHeight, metresAt, spread, stateLine, whereLine } from "./journey";
import { isWorldPath } from "./path";
import { daylight, inkFor, taipeiHour } from "./scene/daylight";

const T = Date.parse("2026-12-22T03:00:00Z");
const MIN = 60_000;
const on = (over: Partial<Journey>): Journey => ({ ...journeyDemo("walking"), at: new Date(T).toISOString(), km: 12.4, next_km: 12.6, ...over });

describe("where she is", () => {
  it("walks on from the last answer, never past what it covers", () => {
    const j = on({});
    expect(metresAt(j, T)).toBe(12_400);
    expect(metresAt(j, T + 2 * MIN)).toBeCloseTo(12_500, 5);
    expect(metresAt(j, T + 60 * MIN)).toBe(12_600);
    // a clock behind the Core's does not move her back
    expect(metresAt(j, T - MIN)).toBe(12_400);
  });

  it("comes nearer on the way home, never past the door", () => {
    const j = on({ heading: "home", km: 1, next_km: 0.85 });
    expect(metresAt(j, T + 2 * MIN)).toBeCloseTo(900, 5);
    expect(metresAt(j, T + 60 * MIN)).toBe(850);
    expect(metresAt({ ...j, next_km: null }, T + 600 * MIN)).toBe(0);
  });

  it("stays where she stands", () => {
    expect(metresAt(on({ walking: false, pause: "talking" }), T + 60 * MIN)).toBe(12_400);
  });

  it("asks again before the answer runs out, at least once a minute", () => {
    expect(askAgainIn(on({}), T)).toBe(MIN);
    expect(askAgainIn(on({ next_km: 12.42 }), T)).toBeCloseTo(24_000, 0);
    expect(askAgainIn(on({ next_km: 12.4 }), T)).toBe(10_000);
    expect(askAgainIn(undefined, T)).toBe(MIN);
  });
});

describe("the words", () => {
  it("says the distance and what she does", () => {
    expect(journeyLine(on({}), T)).toBe("往北 12.4 公里,在走路");
    expect(stateLine(on({}), T)).toBe("在走路,離樹線還有 47.6 公里");
    expect(stateLine(on({ km: 1.2, next_km: null }), T)).toBe("在走路,還看得到家");
    expect(stateLine(on({ km: 61, next_km: null, place: "forest" }), T)).toBe("在走路,四周都是樹");
    expect(doingLine(on({ walking: false, sleeping: true, pause: "night" }))).toBe("在雪洞裡睡著了");
    expect(doingLine(on({ walking: false, pause: "live" }))).toBe("停在這裡直播");
    expect(doingLine(on({ walking: false, heading: "home", pause: null }))).toBe("在回家的路上");
  });

  it("says she is home, and how the day was", () => {
    const home = on({ place: "home", km: 0, walking: false, heading: null, today_km: 3.2 });
    expect(whereLine(home, T)).toBe("在家");
    expect(stateLine(home, T)).toBe("今天走了 3.2 公里");
    expect(journeyLine({ ...home, today_km: 0 }, T)).toBe("在家");
    expect(journeyLine({ ...home, sleeping: true }, T)).toBe("在家,睡著了");
  });

  it("counts what is left without naming it", () => {
    expect(foundLine(on({ finds: [], unknown: 12 }))).toBe("她還沒碰到什麼");
    expect(foundLine(journeyDemo("asleep"))).toBe("碰到 4 樣東西,還有 8 樣沒碰到");
    expect(foundLine({ ...journeyDemo("asleep"), unknown: 0 })).toBe("碰到 4 樣東西");
  });

  it("names a day by the calendar in Taipei", () => {
    expect(dayLabel("2026-12-21T17:00:00Z")).toBe("12 月 22 日");
    expect(dayLabel("2026-12-21")).toBe("12 月 21 日");
    expect(dayLabel("?")).toBe("?");
  });
});

describe("the map", () => {
  it("has the house at the foot, the field below the forest, and nothing over the top", () => {
    expect(mapHeight(0, 60)).toBe(0);
    expect(mapHeight(30, 60)).toBeCloseTo(0.42);
    expect(mapHeight(64, 60)).toBeGreaterThan(mapHeight(60, 60));
    expect(mapHeight(200, 60)).toBe(1);
  });

  it("keeps the names apart", () => {
    const out = spread([10, 12, 13, 95], 20, 100);
    for (let i = 1; i < out.length; i++) expect((out[i] ?? 0) - (out[i - 1] ?? 0)).toBeGreaterThanOrEqual(20);
    expect(Math.max(...out)).toBeLessThanOrEqual(100);
    expect(spread([80, 95, 99], 20, 100)).toEqual([60, 80, 100]);
    expect(spread([], 20, 100)).toEqual([]);
  });
});

describe("the hour", () => {
  it("is Taipei's, wherever the page is opened", () => {
    expect(taipeiHour(Date.parse("2026-12-22T03:30:00Z"))).toBeCloseTo(11.5);
    expect(taipeiHour(Date.parse("2026-12-22T18:00:00Z"))).toBeCloseTo(2);
  });

  it("goes round without a jump, and has colours for every hour", () => {
    for (let h = 0; h < 24; h += 0.25) for (const v of [...daylight(h).lit, ...daylight(h).zen]) expect(Number.isFinite(v)).toBe(true);
    const [a, b] = [daylight(23.999), daylight(0)];
    for (const [i, v] of a.lit.entries()) expect(v).toBeCloseTo(b.lit[i] ?? 0, 3);
  });

  it("writes dark on the snow by day, light at night, between the trees too", () => {
    expect(inkFor(12, false)).toBe("dark");
    expect(inkFor(1, false)).toBe("light");
    expect(inkFor(12, true)).toBe("dark");
    expect(inkFor(1, true)).toBe("light");
  });
});

it("knows its own address", () => {
  expect(isWorldPath("/world?journey=home")).toBe(true);
  expect(isWorldPath("/world/")).toBe(true);
  expect(isWorldPath("/worlds")).toBe(false);
});
