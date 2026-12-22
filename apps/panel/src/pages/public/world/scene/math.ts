// The numbers every part of the scene shares. One scene unit is one metre and north is -z. No `three` here.

export const TAU = Math.PI * 2;
export type Rgb = readonly [number, number, number];

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const smooth = (a: number, b: number, v: number) => {
  const k = clamp((v - a) / (b - a));
  return k * k * (3 - 2 * k);
};

export function rgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** A seeded stream of 0..1, so the same place looks the same to everyone. */
export function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 0..1 for a cell of a grid. */
export function hash(x: number, y: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Gradient noise that repeats every `wx`, `wy`. */
export function perlin(px: number, py: number, wx: number, wy: number, s: number): number {
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const fx = px - x0;
  const fy = py - y0;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const g = (i: number, j: number) => {
    const a = hash((((x0 + i) % wx) + wx) % wx + s * 131, (((y0 + j) % wy) + wy) % wy + s * 57) * TAU;
    return Math.cos(a) * (fx - i) + Math.sin(a) * (fy - j);
  };
  return lerp(lerp(g(0, 0), g(1, 0), u), lerp(g(0, 1), g(1, 1), u), v) * 1.5;
}

/**
 * Her way north is not quite straight: how far east of the line she is, `m` metres from the house. The ground's
 * shader has the same (`way(z)`, from the scene's own `z`).
 */
export const path = (m: number) => -(9 * Math.sin(m * 0.0031) + 2.6 * Math.sin(m * 0.021) + 1.1 * Math.sin(m * 0.057 - 1.3));
export const WAY_GLSL =
  "uniform float from;float way(float z){float m=from-z;return -(9.*sin(m*.0031)+2.6*sin(m*.021)+1.1*sin(m*.057-1.3));}";

/** Her house, in metres: outside and inside are the same one. */
export const HOUSE = { long: 7.2, broad: 4.8, wall: 2.35, ridge: 4.5 } as const;

/** The length of one of her steps on the snow. */
export const STEP = 0.31;
