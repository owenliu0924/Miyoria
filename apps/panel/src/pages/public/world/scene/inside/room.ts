// Her one room. The gable with the window she looks out of is at -z, the long wall with the door at -x; the two near
// walls are lifted off. The walls are as high as the house is outside (`HOUSE`).

import type { BufferGeometry } from "three";
import { suitcase } from "../her";
import { clamp, HOUSE, hash, lerp, smooth, TAU } from "../math";
import { ball, Shapes, WHITE } from "../shapes";
import { APART, away, band, block, type Build, card, geo, ring, rod, sheet, type Triple, turned } from "./build";
import { DEEP, LAMP } from "./light";
import type { PictureSheet } from "./sheet";

export const X = HOUSE.broad / 2;
export const Z = DEEP;
const EAVE = HOUSE.wall;
const TOP = HOUSE.ridge;
const SLOPE = (TOP - EAVE) / X;
export const gableTop = (x: number) => TOP - SLOPE * Math.abs(x);

const BOARD = ["#83726b", "#8f7d74", "#796862", "#978479", "#88766e"] as const;
const FLOOR = ["#9c7a5f", "#a98568", "#927056", "#b08d6f", "#a07d62"] as const;
const BEAM = "#5e4a47";
const IRON = "#3b3b4a";
const DARK = "#2b2b38";
const BRASS = "#c9a76c";
const SNOW = "#eef3fb";
const tone = (list: readonly string[], i: number) => list[Math.floor(hash(i, 4) * list.length)] ?? BEAM;

// ---- where the furniture is
/** The shelf by the long wall: the top of each board. */
export const SHELF = { z0: -1.52, z1: -0.28, x: -2.19, tops: [0.16, 0.59, 1.02, 1.45] } as const;
/** The long shelf over the window. */
export const HIGH = { x0: -0.95, x1: 2.12, y: 2.18, z: -2.72 } as const;
export const BED = { x: 1.7, w: 1.12, z0: -2.82, z1: -1.02, y: 0.5 } as const;
export const TABLE = { x: 1, z: 0.72, y: 0.33 } as const;
export const CHEST = { x: -2.08, z: 0.475, y: 0.46 } as const;
export const STOOL = { x: -0.6, z: -1.95, y: 0.305 } as const;
const CUSHION = { x: 0.02, z: 0.76 } as const;
const RUG = { x: 0.15, z: 0.8, r: 1.24 } as const;
/** A beam across under the ridge; the lantern hangs from it. */
const TIE = 2.98;

/** With how many things the long shelf goes up over the window, and the string of small lights under the roof. */
export const WALL_SHELF = 20;
export const LIGHTS = 12;
export const BULBS: readonly Triple[] = Array.from({ length: 13 }, (_, i) => {
  const k = i / 12;
  const x = lerp(-2.1, 2.1, k);
  return [x, gableTop(x) - 0.24 - 0.16 * Math.abs(Math.sin(k * Math.PI * 4)), -Z + 0.07];
});

/** How she left the room. */
export interface RoomState {
  things: number;
  /** In bed, under the quilt. */
  asleep: boolean;
  /** Away: her coat, her boots and the suitcase are with her. */
  out: boolean;
}

/** A length with holes in it: what is left. */
const without = (a: number, b: number, holes: readonly (readonly [number, number])[]) =>
  holes.reduce<(readonly [number, number])[]>(
    (list, [p, q]) => list.flatMap(([s, e]) => (q <= s || p >= e ? [[s, e] as const] : ([[s, p], [q, e]] as const).filter(([c, d]) => d - c > 0.01))),
    [[a, b]],
  );

/** A long heap of snow, `l` along x, soft over the edge and not quite even. */
function snowRoll(l: number, w: number, h: number): BufferGeometry {
  const g = sheet(Math.round(l / 0.12), 12, (u, v) => {
    const q = Math.PI * (v * 1.16 - 0.08);
    const end = (1 - Math.abs(u * 2 - 1) ** 16) ** 0.5;
    const n = 1 + 0.16 * Math.sin(u * l * 3.1 + 1) + 0.09 * Math.sin(u * l * 7.3);
    return [(u - 0.5) * l, Math.sin(q) * h * n * end, -Math.cos(q) * w * 0.5 * (0.94 + 0.06 * n) * (0.7 + 0.3 * end)];
  });
  return away(g, [0, -0.3, 0]);
}

function shell(b: Build) {
  for (let i = 0; i < 24; i++) {
    const x = -X + 0.1 + i * 0.2;
    const cut = lerp(-1.6, 1.8, hash(i, 9));
    [[-Z, cut], [cut, Z]].forEach(([s = 0, e = 0], k) => {
      b.add(block(0.194, 0.08, e - s - 0.006, 0.006, 0.062), tone(FLOOR, i * 2 + k), { p: [x, -0.04, (s + e) / 2] });
    });
  }
  b.add(block(2 * X + 0.24, 0.24, 2 * Z + 0.24, 0.02), "#3b3340", { p: [0, -0.17, 0] });
  // skirting: no light gets in under the walls
  b.add(block(0.035, 0.11, 4.32, 0.01, 0.07), "#6b5650", { p: [-X + 0.012, 0.05, -0.74] })
    .add(block(0.035, 0.11, 0.46, 0.01, 0.07), "#6b5650", { p: [-X + 0.012, 0.05, 2.67] })
    .add(block(2 * X, 0.11, 0.035, 0.01, 0.07), "#6b5650", { p: [0, 0.05, -Z + 0.012] });
  // the sills the near walls stood on
  b.add(block(0.13, 0.13, 2 * Z + 0.26, 0.02, 0.1), BEAM, { p: [X + 0.065, 0.015, 0] }).add(block(2 * X + 0.13, 0.13, 0.13, 0.02, 0.1), BEAM, { p: [0, 0.015, Z + 0.065] });
  // the long wall: lying boards, the door and a window in it
  for (let r = 0; r < 12; r++) {
    const y = r * 0.2;
    const holes: [number, number][] = [];
    if (y >= 0.79 && y < 1.79) holes.push([-0.045, 0.995]);
    if (y < 1.79) holes.push([1.5, 2.4]);
    for (const [s, e] of without(-Z, Z, holes)) b.add(block(0.07, 0.196, e - s, 0.012, 0.07), tone(BOARD, r + 20), { p: [-X - 0.035 + (r % 2) * 0.004, y + 0.1, (s + e) / 2] });
  }
  b.add(block(0.09, 2.5, 2 * Z + 0.14), "#3a3440", { p: [-X - 0.12, 1.2, 0] });
  // the gable: standing boards up to the roof
  for (let i = 0; i < 24; i++) {
    const x = -X + 0.1 + i * 0.2;
    for (const [s, e] of without(0, gableTop(x) + 0.12, Math.abs(x) < 0.52 ? [[0.8, 1.8]] : [])) {
      b.add(block(0.194, e - s, 0.07, 0.01, 0.075), tone(BOARD, i + 41), { p: [x, (s + e) / 2, -Z - 0.035] });
    }
  }
  const back = -Z - 0.14;
  b.add(geo([-X, 0, back, X, 0, back, X, EAVE, back, 0, TOP - 0.02, back, -X, EAVE, back], [0, 1, 2, 0, 2, 4, 4, 2, 3]), "#3a3440");
  for (const [x, z] of [[-X, -Z], [-X, Z], [X, -Z]] as const) b.add(block(0.17, EAVE + 0.12, 0.17, 0.02, 0.12), BEAM, { p: [x, EAVE / 2, z] });
  b.add(block(0.2, 0.14, 2 * Z + 0.3, 0.02, 0.12), BEAM, { p: [-X - 0.04, EAVE + 0.05, 0] });
  // what is left of the roof along the two walls, with its snow
  const wide = X + 0.3;
  const long = Math.hypot(wide, SLOPE * wide);
  const lean = Math.atan(SLOPE);
  for (const s of [-1, 1]) {
    b.add(block(long, 0.1, 0.34, 0.015, 0.14), "#443b47", { p: [(s * wide) / 2, TOP - (SLOPE * wide) / 2 + 0.07, -Z - 0.07], r: [0, 0, -s * lean] });
    b.add(snowRoll(long + 0.06, 0.4, 0.2), SNOW, { p: [(s * (X + 0.33)) / 2, TOP - (SLOPE * wide) / 2 + 0.12, -Z - 0.1], r: [0, 0, -s * lean] });
  }
  b.add(ball(1, 18, 10), SNOW, { p: [0, TOP + 0.14, -Z - 0.1], s: [0.3, 0.22, 0.225] });
  b.add(snowRoll(2 * Z + 0.3, 0.42, 0.2), SNOW, { p: [-X - 0.13, EAVE + 0.11, 0], r: [0, Math.PI / 2, 0] });
  // the ridge beam, sawn off, and the beam across the gable
  b.add(block(0.15, 0.2, 1.75, 0.025, 0.12), BEAM, { p: [0, TOP - 0.18, -Z + 0.8] }).add(rod(0.05, 0.05, 0.012, 12), "#b99a78", { p: [0, TOP - 0.18, -Z + 1.676], r: [Math.PI / 2, 0, 0] });
  b.add(block(2 * (X - (TIE - EAVE) / SLOPE) + 0.06, 0.13, 0.1, 0.02, 0.1), BEAM, { p: [0, TIE, -Z + 0.05] });
}

/** Frame, cross and sill of a window, its curtains pulled aside; the glass is drawn apart. */
function windowIn(b: Build) {
  const w = 1.04;
  const h = 0.94;
  for (const s of [-1, 1]) {
    b.add(block(0.1, h + 0.2, 0.11, 0.014, 0.1), BEAM, { p: [s * (w / 2 + 0.04), 0, 0.03] }).add(block(w + 0.24, 0.1, 0.12, 0.014, 0.1), BEAM, { p: [0, s * (h / 2 + 0.04), 0.03] });
    b.add(ball(0.026, 10, 8), BRASS, { p: [s * 0.71, 0.6, 0.12] });
    const cloth = sheet(26, 14, (u, v) => {
      const pull = 0.27 * (1 - 0.42 * Math.sin(Math.min(1, v * 1.35) * Math.PI) ** 2 * (v < 0.74 ? 1 : 0.6));
      return [s * (0.68 - u * pull * (1 - 0.1 * v)), 0.605 - v * 0.98, 0.115 + 0.022 * Math.sin(u * 24) * (0.5 + 0.5 * v)];
    });
    b.add(away(cloth, [0, 0, -5]), "#a9574c", { tint: (_x, y) => (y < -0.33 && y > -0.36 ? "#e8dcc6" : y < 0.42 && y > 0.4 ? "#b9665a" : "#a8564b") });
  }
  b.add(block(0.042, h, 0.05, 0.008, 0.1), BEAM).add(block(w, 0.042, 0.05, 0.008, 0.1), BEAM, { p: [0, 0.02, 0] });
  b.add(block(w + 0.34, 0.045, 0.24, 0.014, 0.06), "#86695a", { p: [0, -h / 2 - 0.02, 0.12] });
  b.add(rod(0.013, 0.013, 1.42, 8), BRASS, { p: [0, 0.6, 0.12], r: [0, 0, Math.PI / 2] });
}

function stove(b: Build) {
  const iron = { glow: APART };
  const plate: [number, number][] = [[0.83, 0], [0.83, 0.035], [0.8, 0.05], ...Array.from({ length: 10 }, (_, i): [number, number] => [0.72 - i * 0.08, 0.05])];
  b.add(turned(plate, 48), "#66636f", { p: [-1.72, 0, -2.22], s: [0.8, 1, 0.8] });
  b.at([-1.68, 0.05, -2.2], [0, 0.72, 0], 1, () => {
    for (const x of [-0.24, 0.24]) for (const z of [-0.2, 0.2]) b.add(rod(0.03, 0.022, 0.16, 8), DARK, { ...iron, p: [x, 0.08, z] });
    b.add(block(0.66, 0.56, 0.54, 0.05), IRON, { ...iron, p: [0, 0.43, 0], top: "#454556" })
      .add(block(0.74, 0.05, 0.62, 0.02), DARK, { ...iron, p: [0, 0.73, 0] })
      .add(block(0.7, 0.05, 0.58, 0.02), DARK, { ...iron, p: [0, 0.16, 0] })
      .add(block(0.46, 0.36, 0.03, 0.03), DARK, { ...iron, p: [0, 0.45, 0.275] })
      .add(block(0.36, 0.26, 0.03, 0.02), "#ff8a2e", { p: [0, 0.45, 0.283], glow: 1, top: "#ffc25e" });
    for (const x of [-0.09, 0, 0.09]) b.add(block(0.014, 0.27, 0.02, 0.005), DARK, { ...iron, p: [x, 0.45, 0.302] });
    b.add(rod(0.012, 0.012, 0.12, 8), "#b99a68", { p: [0.215, 0.45, 0.31] }).add(ball(0.02, 8, 6), "#b99a68", { p: [0.215, 0.52, 0.31] });
    // the pipe, up to where the roof was
    b.add(rod(0.085, 0.085, 2.5, 16), IRON, { ...iron, p: [0, 1.98, -0.12] });
    for (const y of [0.8, 1.7, 2.6]) b.add(rod(0.1, 0.1, 0.05, 16), DARK, { ...iron, p: [0, y, -0.12] });
    b.add(rod(0.135, 0.1, 0.07, 16), DARK, { ...iron, p: [0, 3.24, -0.12] });
    // the pot, always on
    b.at([0.08, 0.76, 0.11], [0, 0.5, 0], 1, () => {
      b.add(turned([[0, 0], [0.13, 0], [0.155, 0.03], [0.16, 0.15], [0.15, 0.16], [0, 0.16]], 24), "#a4483a", { top: "#bb5a45" })
        .add(turned([[0.165, 0.15], [0.165, 0.165], [0.1, 0.195], [0, 0.205]], 24), "#c4644c", { p: [0.012, 0.008, 0], r: [0, 0, -0.1] })
        .add(ball(0.024, 10, 8), DARK, { p: [0.03, 0.225, 0] });
      for (const s of [-1, 1]) b.add(ring(0.035, 0.011, 6, 10, Math.PI), DARK, { p: [s * 0.16, 0.115, 0], r: [Math.PI / 2, 0, (-s * Math.PI) / 2] });
      b.add(rod(0.01, 0.012, 0.3, 6), "#a98568", { p: [-0.1, 0.24, 0.03], r: [0.2, 0, 0.55] });
    });
  });
  // cut wood, dry and close by
  let n = 0;
  for (let r = 0; r < 4; r++) {
    for (let i = 0; i < 4 - (r % 2); i++) {
      const bark = tone(["#7a5f50", "#866a59", "#6e5548"], n);
      b.add(rod(0.062, 0.062, 0.42, 9), bark, {
        p: [-1.0 + i * 0.128 + (r % 2) * 0.064, 0.065 + r * 0.112, -2.68],
        r: [Math.PI / 2, n++, 0],
        tint: (x, _y, z, _nx, ny) => (Math.abs(ny) > 0.9 ? (Math.hypot(x, z) < 0.03 ? "#c79f76" : "#d3b189") : bark),
      });
    }
  }
}

function bed(b: Build, sheetOf: PictureSheet, asleep: boolean) {
  const { x, w, z0, z1 } = BED;
  const l = z1 - z0;
  const mid = (z0 + z1) / 2;
  const wood = "#7a5d4f";
  b.add(block(w + 0.1, 0.92, 0.07, 0.03, 0.12), wood, { p: [x, 0.46, z0 + 0.02] }).add(block(w + 0.1, 0.44, 0.07, 0.03, 0.12), wood, { p: [x, 0.24, z1] });
  for (const s of [-1, 1]) {
    b.add(block(0.06, 0.17, l, 0.02, 0.12), wood, { p: [x + (s * w) / 2, 0.27, mid] });
    for (const [z, h] of [[z0 + 0.02, 1], [z1, 0.5]] as const) {
      const px = x + s * (w / 2 + 0.02);
      b.add(block(0.09, h, 0.09, 0.02), "#6a4f45", { p: [px, h / 2, z] }).add(ball(0.052, 12, 9), "#6a4f45", { p: [px, h + 0.03, z] });
    }
  }
  b.add(block(w - 0.04, 0.2, l - 0.08, 0.07, 0.12), "#e6e0d6", { p: [x, 0.38, mid] });
  const pillow = sheet(16, 14, (u, v) => {
    const p = u * 2 - 1;
    const q = v * 2 - 1;
    const e = (Math.max(0, 1 - p ** 6) * Math.max(0, 1 - q ** 6)) ** 0.45;
    return [p * 0.4 * (1 - 0.06 * q * q), 0.15 * e * (1 - (asleep ? 0.5 : 0.28) * Math.exp(-(p * p * 5 + q * q * 4))), -q * 0.215 * (1 - 0.07 * p * p)];
  });
  b.add(pillow, "#f1ede6", { p: [x, 0.465, z0 + 0.33] });
  // the quilt: thrown back when she is up, over her when she sleeps
  const from = z0 + (asleep ? 0.62 : 0.8);
  const to = z1 - 0.05;
  const half = w / 2 + 0.05;
  const quilt = sheet(34, 34, (u, v) => {
    const s = (u - 0.5) * (w + 0.62);
    const over = Math.max(0, Math.abs(s) - half + 0.05);
    const side = Math.sign(s) * Math.min(Math.abs(s), half + 0.012 * Math.sin(v * 17 + u * 4));
    let y = 0.505 - over * 0.98 + 0.012 * Math.sin(v * 21 + u * 9) * (over > 0 ? 0.3 : 1) + 0.01 * Math.sin(u * 23 - v * 6);
    if (over > 0) y -= 0.03;
    if (asleep) {
      // shoulders, then legs, and knees a little drawn up
      y += 0.25 * Math.exp(-((s / lerp(0.27, 0.17, v)) ** 2)) * smooth(0, 0.06, v + 0.05) * lerp(1, 0.6, v);
      y += 0.09 * Math.exp(-(((s - 0.1) / 0.15) ** 2) - ((v - 0.55) / 0.13) ** 2);
    } else {
      y += 0.09 * Math.exp(-((v - 0.04) ** 2) * 260) * (over > 0 ? 0.3 : 1) + 0.045 * Math.exp(-((v - 0.3 - s * 0.35) ** 2) * 190);
    }
    return [x + side, y, lerp(from, to, v) + (over > 0 ? 0.015 * Math.sin(v * 26) : 0)];
  });
  b.add(away(quilt, [x, 0, (from + to) / 2]), "#ffffff", { rect: sheetOf.quilt });
  const edge: Triple[] = [[x - half + 0.02, 0.5, from], [x - 0.27, asleep ? 0.64 : 0.555, from + 0.02], [x + 0.02, asleep ? 0.755 : 0.6, from], [x + 0.28, asleep ? 0.63 : 0.56, from + 0.02], [x + half - 0.02, 0.5, from]];
  b.add(band(edge, () => [0.075, 0.034], 26, 10), "#dfe6ee");
}

function door(b: Build) {
  const x = -X;
  const z = 1.95;
  for (const s of [-1, 1]) b.add(block(0.12, 1.92, 0.11, 0.015, 0.1), BEAM, { p: [x + 0.02, 0.93, z + s * 0.49] });
  b.add(block(0.12, 0.12, 1.12, 0.015, 0.1), BEAM, { p: [x + 0.02, 1.86, z] });
  for (let i = 0; i < 5; i++) b.add(block(0.05, 1.78, 0.172, 0.012, 0.1), ["#7a4c3c", "#845443", "#744838"][i % 3] ?? BEAM, { p: [x - 0.03, 0.9, z - 0.35 + i * 0.175] });
  for (const y of [0.35, 1.45]) b.add(block(0.03, 0.1, 0.8, 0.01, 0.1), "#5c3b32", { p: [x + 0.005, y, z] }).add(block(0.012, 0.05, 0.42, 0.005), "#302b36", { p: [x + 0.025, y, z + 0.22] });
  b.add(block(0.16, 0.05, 0.98, 0.012, 0.08), BEAM, { p: [x - 0.03, 0.012, z] });
  b.add(ball(0.035, 12, 9), BRASS, { p: [x + 0.05, 0.9, z - 0.33] }).add(rod(0.012, 0.012, 0.06, 8), BRASS, { p: [x + 0.02, 0.9, z - 0.33], r: [0, 0, Math.PI / 2] });
  // a mat, with the snow she brought in
  b.add(block(0.52, 0.022, 0.86, 0.01, 0.08), "#76604f", { p: [x + 0.42, 0.012, z] }).add(block(0.42, 0.024, 0.74, 0.01, 0.08), "#8f755e", { p: [x + 0.42, 0.014, z] });
  for (const [dx, dz, s] of [[0.36, -0.12, 0.07], [0.5, 0.16, 0.05], [0.68, -0.3, 0.035], [0.28, 0.3, 0.04]] as const) b.add(ball(1, 10, 6), SNOW, { p: [x + dx, 0.022, z + dz], s: [s, 0.014, s * 0.8] });
}

/** Between the door and the window: her coat, scarf and boots and the suitcase, or two empty hooks. */
function coat(b: Build, out: boolean) {
  const x = -X;
  const z = 1.245;
  b.add(block(0.03, 0.09, 0.4, 0.01), "#6a4f45", { p: [x + 0.02, 1.72, z] });
  for (const s of [-0.1, 0.12]) b.add(rod(0.011, 0.014, 0.09, 8), BRASS, { p: [x + 0.07, 1.72, z + s], r: [0, 0, 1.2] });
  if (out) return;
  b.at([x + 0.12, 0, z - 0.06], [0, Math.PI / 2, 0], 1, () => {
    const cloth = sheet(26, 16, (u, v) => {
      const a = u * TAU;
      const w = lerp(0.085, 0.2, v ** 0.6) * (1 + 0.07 * Math.sin(a * 5 + 1) * v);
      const d = lerp(0.05, 0.085, v) * (1 + 0.1 * Math.sin(a * 5) * v);
      return [Math.cos(a) * w, 1.7 - v * 0.74, Math.sin(a) * d];
    });
    b.add(away(cloth, [0, 1.3, 0]), "#2f4274", { top: "#3b5088" });
    for (const s of [-1, 1]) {
      b.add(band([[s * 0.1, 1.64, 0], [s * 0.19, 1.5, 0.02], [s * 0.205, 1.2, 0.04]], (k) => [lerp(0.05, 0.058, k), lerp(0.05, 0.058, k)], 10, 9), "#31467a").add(rod(0.06, 0.06, 0.03, 10), "#e6dccb", { p: [s * 0.205, 1.19, 0.04] });
    }
    for (let i = 0; i < 3; i++) b.add(block(0.09, 0.022, 0.02, 0.008), "#d8c39c", { p: [0, 1.52 - i * 0.15, 0.085 + i * 0.004] });
    b.add(ring(0.085, 0.03, 8, 18), "#33477b", { p: [0, 1.66, 0.015], r: [1.2, 0, 0], s: [1, 0.75, 1] });
  });
  b.add(band([[x + 0.09, 1.7, z + 0.13], [x + 0.13, 1.5, z + 0.15], [x + 0.11, 1.12, z + 0.17]], () => [0.045, 0.018], 12, 8), "#e6dccb");
  b.add(band([[x + 0.08, 1.7, z + 0.11], [x + 0.08, 1.5, z + 0.2], [x + 0.09, 1.28, z + 0.21]], () => [0.04, 0.016], 12, 8), "#d9cdb8");
  // one boot stands, one has fallen over
  const boot = (p: Triple, r: Triple) =>
    b.at(p, r, 1.05, () => {
      b.add(turned([[0, 0], [0.058, 0], [0.06, 0.05], [0.056, 0.2], [0.066, 0.215], [0.066, 0.24], [0.05, 0.245], [0.044, 0.2], [0, 0.19]], 16), "#e6dccb")
        .add(ball(1, 12, 9), "#e6dccb", { p: [0, 0.042, 0.06], s: [0.056, 0.044, 0.085] })
        .add(block(0.115, 0.02, 0.24, 0.01), "#2e2933", { p: [0, 0.006, 0.03] });
    });
  boot([x + 0.3, 0.01, 1.2], [0, 1.2, 0]);
  boot([x + 0.5, 0.065, 1.36], [0, 0.5, 1.5]);
  b.at([x + 0.16, 0.115, 2.64], [0, 0.12, 0], 1, () => b.add(suitcase(new Shapes(), 0, 0).geometry(), WHITE));
}

function table(b: Build, sheetOf: PictureSheet) {
  const { x, z, y } = TABLE;
  b.add(turned([[0, y - 0.045], [0.41, y - 0.045], [0.44, y - 0.03], [0.44, y - 0.01], [0.425, y], [0.28, y], [0.14, y], [0, y]], 40), "#a07a5e", { p: [x, 0, z] });
  for (let i = 0; i < 3; i++) {
    const a = i * 2.094 + 0.5;
    b.add(rod(0.03, 0.022, y - 0.03, 10), "#7a5d4f", { p: [x + Math.cos(a) * 0.29, (y - 0.03) / 2, z + Math.sin(a) * 0.29], r: [Math.sin(a) * 0.13, 0, Math.cos(a) * 0.13] });
  }
  // tea, half drunk, and a plate with one bite left
  b.at([x - 0.24, y, z + 0.2], null, 1, () => {
    const cup = turned([[0, 0], [0.045, 0], [0.052, 0.012], [0.054, 0.09], [0.046, 0.09], [0.044, 0.07], [0, 0.07]], 18);
    b.add(cup, "#6f93ba", { tint: (px, py) => (Math.abs(px) < 0.043 && py > 0.05 ? "#8a5a38" : py > 0.066 ? "#dfe8ee" : "#6f93ba") }).add(ring(0.026, 0.008, 6, 12), "#6f93ba", { p: [-0.06, 0.046, 0] });
  });
  b.at([x + 0.3, y, z + 0.18], null, 1, () =>
    b
      .add(turned([[0.04, 0], [0.085, 0.012], [0.075, 0.014], [0, 0.006]], 20), "#eef0f2")
      .add(ball(1, 12, 9), "#ffffff", { p: [0, 0.032, 0], s: [0.034, 0.028, 0.026], rect: sheetOf.rice })
      .add(block(0.028, 0.03, 0.05, 0.006), "#2f3b34", { p: [0.004, 0.024, 0] }),
  );
}

function stool(b: Build) {
  const { x, y, z } = STOOL;
  b.add(turned([[0, y - 0.045], [0.19, y - 0.045], [0.2, y - 0.03], [0.195, y - 0.005], [0, y]], 26), "#a07a5e", { p: [x, 0, z] });
  for (let i = 0; i < 4; i++) {
    const a = i * 1.571 + 0.785;
    b.add(rod(0.022, 0.018, 0.27, 8), "#7a5d4f", { p: [x + Math.cos(a) * 0.14, 0.135, z + Math.sin(a) * 0.14], r: [-Math.sin(a) * 0.16, 0, Math.cos(a) * 0.16] });
  }
}

function shelves(b: Build, more: boolean) {
  const { z0, z1, x, tops } = SHELF;
  const l = z1 - z0;
  const mid = (z0 + z1) / 2;
  const wood = "#7f6253";
  for (const z of [z0, z1]) b.add(block(0.36, 1.86, 0.04, 0.01, 0.1), wood, { p: [x - 0.02, 0.93, z] });
  for (const y of tops) b.add(block(0.36, 0.035, l, 0.008, 0.07), "#8d6e5d", { p: [x - 0.02, y - 0.018, mid] });
  b.add(block(0.4, 0.04, l + 0.1, 0.012, 0.07), "#6f5548", { p: [x - 0.015, 1.88, mid] }).add(block(0.03, 0.12, l, 0.01, 0.07), wood, { p: [x + 0.13, 0.07, mid] });
  if (!more) return;
  const { x0, x1, y, z } = HIGH;
  b.add(block(x1 - x0, 0.04, 0.27, 0.01, 0.07), "#8d6e5d", { p: [(x0 + x1) / 2, y - 0.02, z - 0.02] });
  for (const k of [0.08, 0.5, 0.92]) {
    b.add(block(0.035, 0.17, 0.035, 0.008), BEAM, { p: [lerp(x0, x1, k), y - 0.12, z - 0.12] }).add(block(0.03, 0.03, 0.24, 0.008), BEAM, { p: [lerp(x0, x1, k), y - 0.1, z - 0.05], r: [0.65, 0, 0] });
  }
}

/** What does not fit any more goes in here. */
function chest(b: Build) {
  b.at([CHEST.x, 0, CHEST.z], [0, Math.PI / 2, 0], 1, () => {
    for (let i = 0; i < 3; i++) b.add(block(0.94, 0.112, 0.44, 0.012, 0.09), ["#7a5a4a", "#856353", "#725344"][i] ?? BEAM, { p: [0, 0.065 + i * 0.116, 0] });
    b.add(block(0.98, 0.07, 0.49, 0.025, 0.09), "#8d6c5a", { p: [0, 0.42, 0] });
    for (const s of [-1, 1]) b.add(block(0.05, 0.44, 0.5, 0.012, 0.09), "#494452", { p: [s * 0.33, 0.232, 0] });
    b.add(block(0.1, 0.1, 0.03, 0.012), BRASS, { p: [0, 0.36, 0.235] });
  });
}

function lantern(b: Build) {
  const { x, y, z } = LAMP;
  const beam = TOP - 0.18;
  b.add(rod(0.007, 0.007, beam - y - 0.2, 6), "#302b36", { p: [x, (beam + y + 0.2) / 2, z] }).add(ring(0.085, 0.009, 6, 18), "#302b36", { p: [x, beam, z], s: [1, 1.35, 1] });
  b.at([x, y + 0.02, z], null, 1.25, () => {
    b.add(rod(0.03, 0.12, 0.08, 14), IRON, { p: [0, 0.17, 0] }).add(rod(0.085, 0.1, 0.04, 14), IRON, { p: [0, -0.13, 0] });
    b.add(turned([[0, -0.1], [0.07, -0.1], [0.098, -0.03], [0.085, 0.06], [0.06, 0.09], [0, 0.09]], 18), "#ffcf85", { glow: 1, top: "#ffe7b8" });
    for (let i = 0; i < 4; i++) {
      const a = i * 1.571 + 0.4;
      b.add(rod(0.006, 0.006, 0.26, 5), "#302b36", { p: [Math.cos(a) * 0.105, 0.01, Math.sin(a) * 0.105] });
    }
  });
}

/** What she was in the middle of. */
function mess(b: Build, sheetOf: PictureSheet) {
  for (const [x, z, a, w, name] of [[-0.72, 1.3, 0.95, 0.34, "一條魚"], [-1.02, 1.05, 0.3, 0.3, "家"], [-0.98, 1.62, 1.3, 0.3, "雪"]] as const) {
    b.at([x, 0.004, z], [0, a, 0], 1, () =>
      b.add(block(w, 0.004, w * 0.92, 0.001), "#f6f0e0").add(card(w * 0.97, w * 0.89), "#ffffff", { p: [0, 0.0035, 0], r: [-Math.PI / 2, 0, 0], rect: sheetOf.drawing(name) }),
    );
  }
  for (const [c, x, z, a] of [["#c0483c", -0.5, 1.52, 0.4], ["#4a78b8", -0.6, 1.62, 1.9], ["#e0a04e", -0.78, 1.72, 2.6], ["#7fa06a", -1.28, 1.36, 0.9]] as const) b.add(rod(0.013, 0.013, 0.1, 8), c, { p: [x, 0.014, z], r: [Math.PI / 2, 0, a] });
  // a cushion with the dent of her
  const { x, z } = CUSHION;
  const cushion = sheet(20, 20, (u, v) => {
    const a = u * TAU;
    const r = Math.sin(clamp(v) * Math.PI * 0.5) * 0.3;
    const e = Math.sqrt(Math.max(0, 1 - v ** 5));
    return [Math.cos(a) * r, 0.022 + 0.085 * e * (1 - 0.3 * Math.exp(-v * v * 7)) + 0.004 * Math.cos(a * 12) * v, Math.sin(a) * r];
  });
  b.add(away(cushion, [0, -1, 0]), "#a65e54", { p: [x, 0.012, z] })
    .add(ring(0.302, 0.013, 6, 44), "#e2d8c4", { p: [x, 0.058, z], r: [Math.PI / 2, 0, 0] })
    .add(ball(0.02, 10, 6), "#e2d8c4", { p: [x, 0.092, z], s: [1, 0.5, 1] });
  // a broom, for the snow
  b.at([-1.98, 0, -1.68], [0.02, 0.5, 0.13], 1, () => {
    const straw = sheet(20, 6, (u, v) => {
      const a = u * TAU;
      const r = lerp(0.03, 0.11, v) * (1 + 0.08 * Math.sin(a * 9));
      return [Math.cos(a) * r, 0.3 - v * 0.29, Math.sin(a) * r * 0.5];
    });
    b.add(rod(0.014, 0.016, 1.15, 8), "#b48f6d", { p: [0, 0.82, 0] })
      .add(straw, "#d0a868", { top: "#b8874a" })
      .add(ring(0.036, 0.01, 6, 14), "#a4483a", { p: [0, 0.27, 0], r: [Math.PI / 2, 0, 0], s: [1, 0.7, 1] });
  });
  // one sock, which nobody picks up
  const sock = band([[0, 0.02, 0], [0.09, 0.022, 0.01], [0.14, 0.02, 0.05], [0.16, 0.018, 0.11]], (k) => {
    const e = Math.sqrt(Math.max(0.001, 1 - Math.max(0, (k - 0.82) / 0.18) ** 2));
    return [0.042 * e, 0.018 * e];
  }, 26, 12);
  b.add(sock, "#e6dccb", { p: [-0.62, 0, -0.62], r: [0, 0.7, 0], s: 1.2, tint: (px, _y, pz) => (px < 0.018 || (px > 0.035 && px < 0.05) || pz > 0.095 ? "#a4544a" : "#e9e0cf") });
}

/** The few things of her own that keep an empty shelf from looking empty; friends' things push them out. */
function own(b: Build) {
  const { x, z0, z1, tops } = SHELF;
  const books = (y: number, from: number, n: number, seed: number) => {
    let z = from;
    for (let i = 0; i < n; i++) {
      const h = lerp(0.2, 0.27, hash(i, seed));
      const w = lerp(0.028, 0.045, hash(i, seed + 1));
      const last = i === n - 1;
      const cover = ["#34497a", "#a4544a", "#d8c7a6", "#6d8f86", "#8fb6c6", "#7a5a86"][Math.floor(hash(i, seed + 2) * 6)] ?? BEAM;
      b.add(block(0.17, h, w, 0.006), cover, { p: [x + 0.01, y + h / 2 - (last ? 0.004 : 0), z + (last ? 0.03 : 0)], r: [last ? 0.24 : 0, 0, 0] });
      z += w + 0.003;
    }
  };
  books(tops[3], z0 + 0.06, 7, 3);
  books(tops[1], z1 - 0.44, 5, 11);
  for (let i = 0; i < 3; i++) b.add(turned([[0, 0], [0.05, 0], [0.1, 0.05], [0.095, 0.05], [0.045, 0.012], [0, 0.012]], 20), ["#dfe8ee", "#6f93ba", "#e2d8c4"][i] ?? WHITE, { p: [x, tops[2] + i * 0.022, z0 + 0.22] });
  b.add(turned([[0, 0], [0.09, 0], [0.12, 0.08], [0.1, 0.2], [0.06, 0.23], [0.06, 0.26]], 20), "#8f4a3f", { p: [x, tops[0], z0 + 0.25] });
  for (let i = 0; i < 4; i++) b.add(block(0.24, 0.05, 0.34, 0.022), ["#e6dccb", "#46629a", "#8fb6c6", "#d8c7a6"][i] ?? WHITE, { p: [x, tops[0] + 0.028 + i * 0.052, z1 - 0.3], r: [0, (hash(i, 2) - 0.5) * 0.15, 0] });
}
/** From how many things on the whole shelf is friends' things. */
export const OWN_UNTIL = 30;

/** Seven places on the shelf that are hers until then: row * 4 + column. */
export const HERS: ReadonlySet<number> = new Set([15, 14, 4, 5, 11, 3, 0]);

export function buildRoom(b: Build, sheetOf: PictureSheet, { things, asleep, out }: RoomState): void {
  shell(b);
  for (const [p, turn] of [[[0, 1.3, -Z], 0], [[-X, 1.3, 0.475], Math.PI / 2]] as const) b.at(p, [0, turn, 0], 1, () => windowIn(b));
  stove(b);
  bed(b, sheetOf, asleep);
  door(b);
  coat(b, out);
  table(b, sheetOf);
  stool(b);
  shelves(b, things >= WALL_SHELF);
  chest(b);
  mess(b, sheetOf);
  if (things < OWN_UNTIL) own(b);
  // the rug's picture goes by place, not by angle
  const first = b.count;
  const rug = sheet(56, 12, (u, v) => {
    const r = RUG.r * Math.min(1, v * 1.09);
    return [Math.cos(u * TAU) * r, v > 0.95 ? 0.002 : 0.022, Math.sin(u * TAU) * r];
  });
  b.add(away(rug, [0, -5, 0]), "#ffffff", { p: [RUG.x, 0, RUG.z] });
  const [u0, v0, u1, v1] = sheetOf.rug;
  for (let i = first; i < b.count; i++) {
    b.uv[i * 2] = lerp(u0, u1, ((b.pos[i * 3] ?? 0) - RUG.x) / RUG.r / 2 + 0.5);
    b.uv[i * 2 + 1] = lerp(v0, v1, ((b.pos[i * 3 + 2] ?? 0) - RUG.z) / RUG.r / 2 + 0.5);
  }
  b.id = APART;
  lantern(b);
  if (things >= LIGHTS) {
    b.add(band(BULBS.map(([x, y, z]): Triple => [x, y + 0.045, z]), () => [0.006, 0.006], 60, 5), "#302b36");
    BULBS.forEach((p, i) => {
      b.add(ball(1, 10, 8), ["#ffcf85", "#ffb46b", "#ffe2b0", "#ff9d7a"][i % 4] ?? WHITE, { p, s: [0.026, 0.036, 0.026], glow: 1 });
    });
  }
  b.id = 0;
}

