import { describe, expect, it } from "vitest";
import { pathsAlong } from "./hand-drawing";

describe("the paths the pencil takes", () => {
  it("follow a line from end to end once, and leave specks out", () => {
    const [w, h] = [40, 20];
    const marked = new Uint8Array(w * h);
    for (let x = 4; x < 36; x++) for (const y of [9, 10]) marked[y * w + x] = 1;
    marked[2 * w + 2] = 1;
    const paths = pathsAlong(marked, w, h);
    expect(paths).toHaveLength(1);
    const xs = paths[0]?.map(([x]) => x) ?? [];
    expect(Math.min(...xs)).toBeLessThan(6);
    expect(Math.max(...xs)).toBeGreaterThan(33);
    // What was passed in is not used up.
    expect(marked[9 * w + 10]).toBe(1);
  });

  it("end, also on a filled patch and on nothing", () => {
    expect(pathsAlong(new Uint8Array(400), 20, 20)).toEqual([]);
    const all = pathsAlong(new Uint8Array(400).fill(1), 20, 20);
    expect(all.every((p) => p.length <= 90)).toBe(true);
  });
});
