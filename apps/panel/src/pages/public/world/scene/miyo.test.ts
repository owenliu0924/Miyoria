import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { blend, CLIPS, type Clip, FACES, faceAt, headTurn, hue, stepPhase } from "./miyo";

/** What the file says it holds; its JSON is the first chunk. */
function glb() {
  const b = readFileSync(join(import.meta.dirname, "miyo.glb"));
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8")) as {
    nodes: { name: string }[];
    animations: { name: string }[];
    materials: { name: string }[];
  };
}

describe("her figure", () => {
  it("has every clip, part and paint the page asks for", () => {
    const { nodes, animations, materials } = glb();
    expect(animations.map((a) => a.name).sort()).toEqual([...CLIPS].sort());
    expect(nodes.map((n) => n.name)).toEqual(expect.arrayContaining(["head", "dress", "dress_frills", "arms", "shoes", "coat", "suitcase", "suitcase_outline"]));
    expect(materials.map((m) => m.name).sort()).toEqual(["atlas", "face", "outline", "skin"]);
  });

  it("has a tile of its own for each face", () => {
    expect(new Set(FACES.map((f) => faceAt(f).join())).size).toBe(FACES.length);
    expect(faceAt("happy")).toEqual([0, 0]);
    expect(faceAt("asleep")).toEqual([0.5, 682 / 2048]);
  });

  it("runs from one clip into the next as one whole, also when she changes her mind", () => {
    let w = Object.fromEntries(CLIPS.map((c) => [c, c === "idle" ? 1 : 0])) as Record<Clip, number>;
    const sum = () => CLIPS.reduce((s, c) => s + w[c], 0);
    for (let i = 0; i < 8; i++) w = blend(w, "walk", 1 / 60);
    expect(w.walk).toBeGreaterThan(0.5);
    expect(w.idle).toBeGreaterThan(0);
    for (let i = 0; i < 90; i++) {
      w = blend(w, "sit_stool", 1 / 60);
      expect(sum()).toBeCloseTo(1, 6);
    }
    expect(w).toMatchObject({ sit_stool: 1, walk: 0, idle: 0 });
  });

  it("puts one foot after the other, and the same way backwards", () => {
    expect(stepPhase(0, false)).toBe(0);
    expect(stepPhase(1, false)).toBe(0.5);
    expect(stepPhase(4, true)).toBe(0.5);
    expect(stepPhase(-0.5, false)).toBeCloseTo(0.75);
  });

  it("turns her head the short way and never too far", () => {
    expect(headTurn(3, -3)).toBeCloseTo(2 * Math.PI - 6);
    expect(headTurn(0, 3)).toBe(1.05);
    expect(headTurn(0.4, 0.4)).toBeCloseTo(0);
  });

  it("keeps her white near white in a coloured light", () => {
    const c = hue(new Vector3(0.42, 0.5, 0.72), 0.22);
    expect(c.z).toBe(1);
    expect(c.x).toBeGreaterThan(0.9);
  });
});
