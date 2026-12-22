// What friends gave her. Names are free, so a thing is one of five plain forms (told by the Core with its price),
// unless somebody made a model for it by its name. Where it stands is a rule, never a hand: see `arrange`.

import type { JourneyHomeThing } from "@miyoria/contracts/api";
import { hash, lerp, TAU } from "../math";
import { ball, pill } from "../shapes";
import { away, band, block, type Build, card, ring, rod, sheet, type Triple, turned } from "./build";
import { BED, CHEST, HERS, HIGH, OWN_UNTIL, SHELF, TABLE, WALL_SHELF, X, Z } from "./room";
import { hashText, type PictureSheet, pickOf } from "./sheet";

type Form = JourneyHomeThing["form"];
type Model = "collar" | "mask" | "rifle" | "ring";
type Draw = (b: Build, name: string, h: number, sheetOf: PictureSheet) => void;

// ---- the forms. Each is about 1 wide, stands on y = 0 and looks to +z.
const CLOTH = ["#6f93ba", "#b45f52", "#e2d8c4", "#6d8f86", "#d2a560"] as const;

const parcel: Draw = (b, name, h, sheetOf) => {
  const c = Math.floor(hash(h, 31) * 8);
  const paper = ["#b98a5e", "#7f9cc0", "#b45f52", "#dccdae", "#6d8f86", "#8d7aa3", "#c99b6c", "#d9a94f"][c] ?? "#b98a5e";
  const tie = ["#a4483a", "#efe6d2", "#e2b25e", "#34497a", "#efe6d2", "#e2b25e", "#46629a", "#8f3f38"][c] ?? "#a4483a";
  const w = lerp(0.78, 1, hash(h, 2));
  const y = lerp(0.42, 0.8, hash(h, 3));
  const d = 0.72;
  b.add(block(w, y, d, 0.035), paper, { p: [0, y / 2, 0] })
    .add(block(0.1, y + 0.02, d + 0.02, 0.03), tie, { p: [w * 0.16, y / 2, 0] })
    .add(block(w + 0.02, y + 0.02, 0.1, 0.03), tie, { p: [0, y / 2, 0] });
  for (const s of [-1, 1]) b.add(ring(0.12, 0.034, 6, 14), tie, { p: [w * 0.16 + s * 0.11, y + 0.06, 0], r: [1.15, 0, s * 0.5], s: [1.15, 0.72, 1] });
  b.add(ball(0.05, 8, 6), tie, { p: [w * 0.16, y + 0.03, 0] });
  b.at([-w * 0.2, y * 0.55, d / 2 + 0.014], [0, 0, 0.08], 1, () => b.add(card(0.36, 0.36), "#ffffff", { rect: sheetOf.tag(name) }));
};

const jar: Draw = (b, name, h, sheetOf) => {
  const fill = pickOf(["#d98a4a", "#b8504e", "#8fb6c6", "#e2c05e", "#7fa06a", "#c78fb0", "#a9795a"], h, 1);
  const lid = pickOf(["#c9a76c", "#a4483a", "#46629a", "#efe6d2"], h, 3);
  const tall = lerp(0.8, 1.05, hash(h, 2));
  b.add(turned([[0, 0], [0.3, 0], [0.34, 0.05], [0.34, tall * 0.72], [0.27, tall * 0.84], [0.27, tall * 0.9]], 20), "#b9d3dc", { tint: (_x, y) => (y < tall * 0.6 ? fill : "#cfe2e8") });
  b.add(rod(0.3, 0.3, 0.13, 18), lid, { p: [0, tall * 0.95, 0] });
  if (hash(h, 4) > 0.45) b.add(turned([[0.29, 0], [0.37, -0.12], [0.2, 0.06], [0, 0.075]], 18), lid, { p: [0, tall * 0.96, 0] });
  b.add(block(0.05, tall * 0.5, 0.02, 0.008), "#f4fbff", { p: [-0.2, tall * 0.42, 0.283], r: [0, -0.62, 0] });
  b.at([0.06, tall * 0.34, 0.345], [0, 0.12, 0], 1, () => b.add(card(0.36, 0.36), "#ffffff", { rect: sheetOf.tag(name) }));
};

const drawing: Draw = (b, name, h, sheetOf) => {
  const w = 0.92;
  const y = hash(h, 1) > 0.5 ? 0.92 : 0.78;
  const c = pickOf(["#7a5d4f", "#c9a76c", "#4a5a86", "#e2d8c4", "#8f4a3f"], h, 2);
  b.at([0, y / 2, 0.02], null, 1, () => {
    for (const s of [-1, 1]) b.add(block(w, 0.085, 0.07, 0.015), c, { p: [0, (s * (y - 0.085)) / 2, 0] }).add(block(0.085, y, 0.07, 0.015), c, { p: [(s * (w - 0.085)) / 2, 0, 0] });
    b.add(card(w - 0.1, y - 0.1), "#ffffff", { p: [0, 0, 0.005], rect: sheetOf.drawing(name) });
  });
};

/** Six kinds of box, so that a row of them is not one box over and over. */
const boxed: Draw = (b, name, h, sheetOf) => {
  const cloth = pickOf(CLOTH, h, 3);
  const label = (p: Triple, s: number, r: Triple = [0, 0, 0]) => b.at(p, r, 1, () => b.add(card(s, s), "#ffffff", { rect: sheetOf.tag(name) }));
  const kind = Math.floor(hash(h, 17) * 6);
  if (kind === 0) {
    // an open crate, the thing in it wrapped in cloth
    const c = pickOf(["#a07a5e", "#86695a", "#b48f6d"], h, 2);
    for (const s of [-1, 1]) {
      for (const y of [0.13, 0.38]) b.add(block(0.96, 0.21, 0.055, 0.015), c, { p: [0, y, s * 0.34] });
      b.add(block(0.055, 0.49, 0.68, 0.015), c, { p: [s * 0.45, 0.25, 0] });
    }
    b.add(block(0.9, 0.04, 0.66, 0.01), c, { p: [0, 0.03, 0] });
    const bundle = sheet(18, 16, (u, v) => {
      const p = u * 2 - 1;
      const q = v * 2 - 1;
      return [p * 0.42, 0.36 + 0.34 * Math.exp(-(p * p + q * q) * 1.9) + 0.045 * Math.sin(p * 6 + q * 3 + h) + 0.03 * Math.sin(q * 9), q * 0.31];
    });
    b.add(away(bundle, [0, -9, 0]), cloth);
    label([0, 0.25, 0.372], 0.34);
  } else if (kind === 1) {
    // cardboard, its flaps up, straw and a corner of something
    for (const s of [-1, 1]) {
      b.add(block(0.92, 0.54, 0.03, 0.008), "#c39a6b", { p: [0, 0.27, s * 0.34] }).add(block(0.03, 0.54, 0.68, 0.008), "#b98f61", { p: [s * 0.445, 0.27, 0] });
      b.add(block(0.9, 0.24, 0.022, 0.006), "#d0a878", { p: [0, 0.6, s * 0.43], r: [s * 0.95, 0, 0] }).add(block(0.022, 0.24, 0.66, 0.006), "#caa070", { p: [s * 0.535, 0.6, 0], r: [0, 0, s * -0.95] });
    }
    b.add(ball(1, 14, 10), "#dcc48a", { p: [0, 0.32, 0], s: [0.42, 0.2, 0.31] }).add(block(0.34, 0.34, 0.24, 0.05), cloth, { p: [-0.08, 0.5, 0], r: [0.3, 0.4, 0.35] });
    label([0.02, 0.27, 0.362], 0.36);
  } else if (kind === 2) {
    // a round tin with a painted band
    const c = pickOf(["#a4544a", "#46629a", "#6d8f86", "#c79a4e"], h, 5);
    b.add(rod(0.4, 0.4, 0.46, 30), c, { p: [0, 0.23, 0] }).add(rod(0.42, 0.42, 0.13, 30), "#e9e0cc", { p: [0, 0.5, 0] }).add(turned([[0.42, 0], [0.36, 0.045], [0, 0.06]], 30), "#e9e0cc", { p: [0, 0.565, 0] });
    b.add(ball(0.05, 10, 8), c, { p: [0, 0.65, 0] });
    for (let i = 0; i < 14; i++) b.add(ball(0.032, 8, 6), "#f0e4c8", { p: [Math.cos((i / 14) * TAU) * 0.4, 0.07, Math.sin((i / 14) * TAU) * 0.4] });
    label([0, 0.26, 0.408], 0.3);
  } else if (kind === 3) {
    // a machine: a front with a round eye, two knobs and an aerial
    const c = pickOf(["#d9cbb0", "#8fb0b8", "#b8705e", "#5d6a8c"], h, 5);
    b.add(block(0.98, 0.56, 0.42, 0.07), c, { p: [0, 0.31, 0] }).add(block(0.9, 0.48, 0.02, 0.01), "#efe7d6", { p: [0, 0.31, 0.21] });
    b.add(rod(0.17, 0.17, 0.03, 24), "#3d4152", { p: [-0.22, 0.31, 0.222], r: [Math.PI / 2, 0, 0] });
    for (const r of [0.05, 0.1, 0.145]) b.add(ring(r, 0.007, 5, 24), "#8c90a0", { p: [-0.22, 0.31, 0.24] });
    for (const x of [0.1, 0.24]) b.add(rod(0.045, 0.045, 0.05, 14), "#a4544a", { p: [x, 0.16, 0.235], r: [Math.PI / 2, 0, 0] });
    b.add(rod(0.011, 0.011, 0.56, 6), "#8c90a0", { p: [0.46, 0.8, -0.1], r: [0, 0, -0.35] }).add(ball(0.026, 8, 6), "#a4544a", { p: [0.555, 1.06, -0.1] });
    for (const x of [-0.36, 0.36]) b.add(rod(0.04, 0.04, 0.04, 8), "#3d4152", { p: [x, 0.02, 0] });
    label([0.19, 0.38, 0.224], 0.24);
  } else if (kind === 4) {
    // a flat box of a game, its lid a little askew, another one under it
    b.add(block(0.98, 0.16, 0.74, 0.02), "#46629a", { p: [0, 0.08, 0], r: [0, 0.07, 0] });
    b.at([0.01, 0.16, 0], [0, -0.09, 0], 1, () => {
      b.add(block(0.92, 0.13, 0.7, 0.015), "#efe6d2", { p: [0, 0.06, 0] }).add(block(0.96, 0.13, 0.74, 0.02), cloth, { p: [0.015, 0.16, 0.01], r: [0, 0.05, 0.035] });
      b.at([0, 0.245, 0.02], [-Math.PI / 2, 0, 0], 1, () => b.add(card(0.52, 0.52), "#ffffff", { rect: sheetOf.drawing(name) }));
    });
    b.add(block(0.1, 0.1, 0.1, 0.02), "#fbf7ee", { p: [0.36, 0.05, 0.48], r: [0, 0.5, 0] }).add(ball(0.014, 6, 5), "#a4483a", { p: [0.36, 0.101, 0.48] });
  } else {
    // a small chest of three drawers, one of them pulled
    const c = pickOf(["#7a5d4f", "#5d7f8c", "#a8604f"], h, 5);
    b.add(block(0.7, 0.9, 0.5, 0.03), c, { p: [0, 0.47, 0] }).add(block(0.78, 0.05, 0.56, 0.015), "#c39a6b", { p: [0, 0.94, 0] });
    [0.2, 0.47, 0.74].forEach((y, i) => {
      const pull = i === 1 ? 0.12 : 0;
      b.add(block(0.6, 0.22, 0.04 + pull * 2, 0.015), "#dcc7a2", { p: [0, y, 0.255 + pull / 2] }).add(ball(0.032, 10, 8), "#c9a76c", { p: [0, y, 0.3 + pull * 1.5] });
      if (pull) b.add(ball(1, 12, 8), cloth, { p: [0.1, y + 0.09, 0.32], s: [0.17, 0.07, 0.06] });
    });
    label([0.19, 0.76, 0.279], 0.17);
  }
};

interface Animal {
  of: RegExp;
  kind: "bird" | "octopus" | "sea" | "rabbit" | "cat" | "frog" | "bear";
  fur: string;
  pale: string;
}
const ANIMALS: readonly Animal[] = [
  { of: /鴨|雞/, kind: "bird", fur: "#efc557", pale: "#f7dc8d" },
  { of: /企鵝|鳥/, kind: "bird", fur: "#46557f", pale: "#f2e8da" },
  { of: /章魚/, kind: "octopus", fur: "#c8746e", pale: "#f2e8da" },
  { of: /[鯊鯨魚]/, kind: "sea", fur: "#7d9dbd", pale: "#f2e8da" },
  { of: /兔/, kind: "rabbit", fur: "#ece4da", pale: "#f2e8da" },
  { of: /[貓狐]/, kind: "cat", fur: "#d79b62", pale: "#f2e8da" },
  { of: /[蛙龍]/, kind: "frog", fur: "#8fb274", pale: "#f2e8da" },
  { of: /熊/, kind: "bear", fur: "#a77b56", pale: "#f2e8da" },
];
const BEAR: Animal = { of: /熊/, kind: "bear", fur: "#c79a6b", pale: "#f5ecdf" };

const plush: Draw = (b, name, h) => {
  const known = ANIMALS.find((a) => a.of.test(name)) ?? pickOf([BEAR, ...ANIMALS.filter((a) => a.kind === "rabbit" || a.kind === "cat")], h, 9);
  const { kind, fur, pale } = known;
  const ink = "#2b2b38";
  if (kind === "sea") {
    b.add(ball(1, 20, 16), fur, { p: [0, 0.26, 0], s: [0.5, 0.27, 0.28], tint: (_x, y) => (y < -0.25 ? pale : fur) });
    for (const s of [-1, 1]) {
      b.add(ball(1, 10, 8), fur, { p: [-0.52, 0.36, s * 0.12], r: [0, s * 0.7, 0.5], s: [0.17, 0.045, 0.09] })
        .add(ball(0.035, 8, 6), ink, { p: [0.33, 0.32, s * 0.195] })
        .add(ball(1, 10, 8), fur, { p: [0.05, 0.13, s * 0.3], r: [s * 0.5, 0, 0], s: [0.1, 0.03, 0.14] });
    }
    b.add(ball(1, 10, 8), fur, { p: [-0.02, 0.55, 0], r: [0, 0, 0.5], s: [0.07, 0.15, 0.035] });
    return;
  }
  b.add(ball(1, 18, 14), fur, { p: [0, 0.27, 0], s: [0.27, 0.29, 0.24] })
    .add(ball(1, 14, 12), pale, { p: [0, 0.255, 0.115], s: [0.185, 0.2, 0.15] })
    .add(ball(1, 20, 16), fur, { p: [0, 0.68, 0.02], s: [0.29, 0.26, 0.26] });
  for (const s of [-1, 1]) {
    b.add(ball(0.03, 8, 6), ink, { p: [s * 0.115, 0.7, 0.255] });
    if (kind === "octopus") for (const q of [0.3, 0.95, 1.6]) b.add(pill(0.06, 0.16), fur, { p: [s * Math.sin(q) * 0.27, 0.07, Math.cos(q) * 0.24], r: [Math.PI / 2, s * q, 0] });
    else b.add(ball(1, 12, 9), fur, { p: [s * 0.17, 0.08, 0.2], s: [0.095, 0.085, 0.15] }).add(ball(1, 12, 9), fur, { p: [s * 0.27, 0.36, 0.08], r: [0.3, 0, s * 0.7], s: [0.075, 0.16, 0.075] });
    if (kind === "bear") b.add(ball(1, 12, 9), fur, { p: [s * 0.21, 0.88, 0], s: [0.095, 0.095, 0.05] });
    if (kind === "rabbit") b.add(ball(1, 12, 10), fur, { p: [s * 0.11, 1.06, -0.02], r: [0, 0, s * -0.16], s: [0.07, 0.25, 0.045] }).add(ball(1, 10, 8), "#d9a3a0", { p: [s * 0.11, 1.05, 0.015], r: [0, 0, s * -0.16], s: [0.038, 0.18, 0.03] });
    if (kind === "cat") b.add(rod(0.001, 0.1, 0.17, 4), fur, { p: [s * 0.18, 0.93, 0], r: [0, 0.78, s * -0.28] });
    if (kind === "frog") b.add(ball(0.095, 12, 9), fur, { p: [s * 0.15, 0.91, 0.06] }).add(ball(0.045, 8, 6), ink, { p: [s * 0.155, 0.93, 0.135] });
  }
  if (kind === "bird") b.add(ball(1, 12, 8), "#e08a45", { p: [0, 0.63, 0.29], s: [0.1, 0.045, 0.11] });
  else b.add(ball(1, 12, 9), pale, { p: [0, 0.62, 0.22], s: [0.12, 0.09, 0.08] }).add(ball(1, 8, 6), ink, { p: [0, 0.655, 0.3], s: [0.034, 0.024, 0.02] });
  b.add(ring(0.17, 0.035, 7, 20), pickOf(["#a4483a", "#46629a", "#e2b25e"], h, 7), { p: [0, 0.46, 0.02], r: [Math.PI / 2, 0, 0] });
};

// ---- the ones with a model of their own, in metres
/** Ten rice balls on a red strap, a bell in front, laid out on a cushion like a crown. */
const collar: Draw = (b, _name, _h, sheetOf) => {
  const cushion = sheet(22, 22, (u, v) => {
    const p = u * 2 - 1;
    const q = 1 - v * 2;
    const e = (Math.max(0, 1 - p ** 8) * Math.max(0, 1 - q ** 8)) ** 0.4;
    return [p * 0.265 * (1 - 0.07 * q * q), 0.075 * e * (1 - 0.35 * Math.exp(-(p * p + q * q) * 3)), q * 0.265 * (1 - 0.07 * p * p)];
  });
  b.add(cushion, "#46629a");
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.add(ball(0.02, 8, 6), "#e2b25e", { p: [x * 0.245, 0.015, z * 0.245] });
  b.add(ring(0.165, 0.014, 6, 40), "#b8433a", { p: [0, 0.105, 0], r: [Math.PI / 2 - 0.1, 0, 0] });
  for (let i = 0; i < 10; i++) {
    const a = ((i + 0.5) / 10) * TAU + Math.PI / 2;
    const g = ball(0.05, 20, 16);
    const P = g.getAttribute("position");
    for (let k = 0; k < P.count; k++) {
      const s = 1 + 0.035 * Math.sin(P.getX(k) * 130 + i) * Math.sin(P.getY(k) * 150 + 1) + 0.03 * Math.cos(P.getZ(k) * 120 + i * 2);
      P.setXYZ(k, P.getX(k) * s, P.getY(k) * s * 0.93, P.getZ(k) * s);
    }
    g.computeVertexNormals();
    b.add(g, "#ffffff", { rect: sheetOf.rice, p: [Math.cos(a) * 0.165, 0.108 - 0.0165 * Math.sin(a), Math.sin(a) * 0.165] });
  }
  b.add(ball(0.03, 14, 10), "#e6b84e", { p: [0, 0.085, 0.215] }).add(block(0.036, 0.007, 0.01, 0.002), "#5b4020", { p: [0, 0.077, 0.243] }).add(ring(0.011, 0.004, 5, 10), "#e6b84e", { p: [0, 0.117, 0.212] });
};

/** Black, pleated, far too much gold: hung by both loops. */
const mask: Draw = (b) => {
  const cloth = sheet(20, 14, (u, v) => {
    const p = u * 2 - 1;
    const q = v * 2 - 1;
    return [p * 0.15 * (1 - 0.1 * q * q), -0.02 - q * 0.088 * (1 - 0.16 * p * p), 0.05 * (1 - p * p) + 0.007 * Math.sin(q * 9)];
  });
  b.add(away(cloth, [0, 0, -0.5]), "#262736", { tint: (_x, y) => (Math.abs(y + 0.02) > 0.077 ? "#d8ab4a" : "#2a2b3d") });
  for (const s of [-1, 1]) b.add(band([[s * 0.142, 0.045, 0.006], [s * 0.15, 0.12, 0.012], [s * 0.06, 0.155, 0.02], [s * 0.115, 0.05, 0], [s * 0.14, -0.08, 0.006]], () => [0.0055, 0.0055], 22, 5), "#e9e4d8");
  const chain = (k: number): [number, number] => {
    const r = 0.0062 * (0.7 + 0.5 * Math.abs(Math.sin(k * 40)));
    return [r, r];
  };
  b.add(band([[-0.13, 0, 0.022], [-0.06, -0.055, 0.05], [0, -0.07, 0.058], [0.06, -0.055, 0.05], [0.13, 0, 0.022]], chain, 60, 6), "#e6b84e");
  for (let i = 0; i < 5; i++) b.add(rod(0.0005, 0.015, 0.05, 4), "#f0c65c", { p: [0.055 - Math.sin(i * 1.2566) * 0.021, 0.018 + Math.cos(i * 1.2566) * 0.021, 0.052], r: [0, 0, i * 1.2566], s: [1, 1, 0.45] });
  b.add(rod(0.01, 0.013, 0.07, 8), "#c9a76c", { p: [0, 0.158, 0.02], r: [Math.PI / 2 - 0.3, 0, 0] });
};

/** A wooden toy: fat, orange at the end, a bow on it. Lies along x, on two pegs. */
const rifle: Draw = (b) => {
  const metal = "#4d5164";
  const wood = "#b0723f";
  const bow = "#e0584a";
  const flat: Triple = [0, 0, Math.PI / 2];
  b.add(block(0.36, 0.095, 0.055, 0.02), metal).add(block(0.27, 0.035, 0.045, 0.015), "#5c6176", { p: [-0.01, 0.055, 0] });
  b.add(block(0.2, 0.075, 0.064, 0.025), wood, { p: [0.27, 0.005, 0], top: "#c4854e" })
    .add(rod(0.016, 0.016, 0.24, 12), wood, { p: [0.29, 0.056, 0], r: flat })
    .add(rod(0.017, 0.017, 0.3, 12), metal, { p: [0.47, 0.012, 0], r: flat })
    .add(rod(0.03, 0.026, 0.075, 14), "#f08a3c", { p: [0.645, 0.012, 0], r: flat })
    .add(block(0.02, 0.07, 0.016, 0.005), metal, { p: [0.56, 0.05, 0] });
  b.add(band([[-0.17, 0, 0], [-0.28, -0.015, 0], [-0.42, -0.05, 0]], (k) => [0.028, lerp(0.036, 0.066, k)], 10, 12), wood).add(block(0.026, 0.14, 0.058, 0.01), "#7a4c2c", { p: [-0.428, -0.05, 0], r: [0, 0, 0.16] });
  b.add(block(0.055, 0.13, 0.045, 0.018), wood, { p: [-0.13, -0.095, 0], r: [0, 0, -0.32] });
  b.add(band([[0.075, -0.03, 0], [0.09, -0.12, 0], [0.14, -0.205, 0], [0.2, -0.25, 0]], () => [0.024, 0.04], 12, 12), "#c0483c").add(ring(0.033, 0.007, 6, 14), metal, { p: [-0.045, -0.065, 0] });
  for (const s of [-1, 1]) {
    b.add(ring(0.045, 0.014, 6, 14), bow, { p: [0.36 + s * 0.05, 0.09, 0.035], r: [0, 0.3 * s, s * 0.5], s: [1.2, 0.75, 1] }).add(band([[0.36, 0.085, 0.04], [0.36 + s * 0.03, 0.03, 0.05], [0.36 + s * 0.055, -0.05, 0.045]], () => [0.016, 0.005], 8, 6), bow);
  }
  b.add(ball(0.02, 10, 8), bow, { p: [0.36, 0.088, 0.045] });
  for (const x of [-0.27, 0.44]) b.add(rod(0.013, 0.016, 0.1, 8), "#c9a76c", { p: [x, x < 0 ? -0.085 : -0.05, -0.035], r: [Math.PI / 2 - 0.2, 0, 0] });
};

/** A small open box, blue velvet, and the ring standing in it: a rice ball for a stone. */
const jewel: Draw = (b, _name, _h, sheetOf) => {
  b.add(block(0.2, 0.09, 0.17, 0.02), "#7a3f3a", { p: [0, 0.045, 0] }).add(block(0.165, 0.02, 0.135, 0.008), "#3f5a94", { p: [0, 0.088, 0] });
  b.at([0, 0.092, -0.08], [-0.32, 0, 0], 1, () => b.add(block(0.2, 0.16, 0.04, 0.018), "#7a3f3a", { p: [0, 0.08, -0.012] }).add(block(0.165, 0.125, 0.012, 0.005), "#4a68a6", { p: [0, 0.08, 0.012] }));
  b.add(ring(0.04, 0.0085, 8, 24), "#e6b84e", { p: [0, 0.125, 0.012] }).add(ball(0.031, 14, 11), "#ffffff", { p: [0, 0.183, 0.012], s: [1.1, 0.92, 1], rect: sheetOf.rice });
  for (let i = 0; i < 12; i++) {
    const r = 0.026 * Math.sqrt((i + 1) / 12);
    const a = i * 2.4;
    b.add(ball(1, 7, 5), "#ffffff", { p: [Math.cos(a) * r * 1.1, 0.186 + Math.sqrt(Math.max(0, 0.0009 - r * r)) * 0.9, 0.012 + Math.sin(a) * r], r: [0, a, 0.4], s: [0.0125, 0.0065, 0.007] });
  }
};

const DRAW: Record<Form | Model, Draw> = { parcel, jar, drawing, plush, box: boxed, collar, mask, rifle, ring: jewel };

/** The presents somebody made a model for, by the name they were given under. */
const MODELS: Readonly<Record<string, Model>> = { 用10塊白飯做成的寵物項圈: "collar", 時髦家豪口罩: "mask", ak47: "rifle", 親手作的白飯戒指: "ring" };
const plain = (name: string) => name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
export const modelOf = (name: string): Model | null => (Object.hasOwn(MODELS, plain(name)) ? (MODELS[plain(name)] ?? null) : null);

/** Where those have their own place; a second one of the same name is a present like any other. */
const OWN: Record<Model, Place> = {
  collar: { p: [TABLE.x + 0.06, TABLE.y, TABLE.z - 0.08], turn: 0.7, size: 1.12 },
  mask: { p: [-X + 0.03, 1.42, 2.66], turn: Math.PI / 2, size: 1.5 },
  rifle: { p: [1.6, 1.62, -Z + 0.07], turn: 0, size: 1.2 },
  ring: { p: [0.3, 0.853, -Z + 0.15], turn: 0.35, size: 0.95 },
};

// ---- where things may stand
interface Place {
  p: Triple;
  turn: number;
  size: number;
}
type Zone = "shelf" | "shelftop" | "high" | "bed" | "gable" | "wall" | "chest" | "sill" | "floor";

function places(count: number): (Place & { zone: Zone })[] {
  const s: (Place & { zone: Zone })[] = [];
  const put = (zone: Zone, p: Triple, turn: number, size: number) => s.push({ zone, p, turn, size });
  const w = SHELF.z1 - SHELF.z0;
  for (const i of [9, 14, 6, 11, 12, 4, 8, 15, 7, 10, 13, 5, 2, 0, 3, 1]) {
    if (count < OWN_UNTIL && HERS.has(i)) continue;
    put("shelf", [SHELF.x, SHELF.tops[Math.floor(i / 4)] ?? 0, SHELF.z1 - (((i % 4) + 0.5) * w) / 4], Math.PI / 2, 0.262);
  }
  for (const z of [-0.55, -1.2, -0.88]) put("shelftop", [SHELF.x, 1.9, z], Math.PI / 2 + (z + 0.9) * 0.7, 0.32);
  if (count >= WALL_SHELF) for (const k of [5, 2, 8, 0, 6, 3, 9, 1, 7, 4]) put("high", [HIGH.x0 + 0.17 + k * 0.303, HIGH.y, HIGH.z], 0, 0.285);
  put("bed", [BED.x + 0.4, BED.y + 0.02, -1.3], 0.25, 0.3);
  put("bed", [BED.x - 0.38, BED.y + 0.02, -1.25], 0.7, 0.29);
  // on the gable under the beam and above it, up to the ridge
  for (const [x, y, k] of [[-0.62, 2.84, 0.4], [0.05, 2.86, 0.42], [0.7, 2.84, 0.4], [-0.4, 3.52, 0.4], [0.32, 3.5, 0.38], [1.3, 2.8, 0.34], [-0.05, 3.98, 0.36], [0.86, 3.36, 0.27], [-0.92, 3.34, 0.27]] as const) put("gable", [x, y - k / 2, -Z + 0.02], 0, k);
  for (const [z, y, k] of [[0.18, 2.08, 0.34], [0.76, 2.1, 0.38], [1.72, 2.14, 0.3], [2.2, 2.12, 0.34], [2.62, 2.0, 0.34], [2.62, 1.02, 0.3]] as const) put("wall", [-X + 0.02, y - k / 2, z], Math.PI / 2, k);
  put("chest", [CHEST.x, CHEST.y, 0.24], Math.PI / 2 + 0.2, 0.3);
  put("chest", [CHEST.x - 0.02, CHEST.y, 0.7], Math.PI / 2 - 0.15, 0.3);
  put("sill", [0.34, 0.85, -Z + 0.13], -0.14, 0.17);
  put("sill", [-0.4, 0.85, -Z + 0.13], 0.14, 0.17);
  put("sill", [-X + 0.13, 0.85, 0.75], Math.PI / 2, 0.16);
  for (const [x, z, a, k] of [[2.08, -0.62, -0.5, 0.44], [2.1, 0.02, -0.35, 0.4], [0.78, -2.55, 0.2, 0.36], [-1.72, 2.62, 0.7, 0.34], [2.12, 0.62, -0.6, 0.36], [-0.25, 2.62, -0.15, 0.3], [2.08, 1.25, -0.4, 0.34], [-1.25, 2.62, 0.5, 0.36], [2.02, 1.9, -0.5, 0.38], [-0.76, 2.64, 0.3, 0.3], [1.95, 2.5, -0.6, 0.34]] as const) put("floor", [x, 0, z], a, k);
  return s;
}
const LIKES: Record<Form, readonly Zone[]> = {
  plush: ["bed", "shelftop", "chest", "floor", "shelf", "high"],
  drawing: ["gable", "wall", "shelf"],
  jar: ["shelf", "sill", "high", "shelftop"],
  box: ["high", "shelf", "chest", "floor", "shelftop"],
  parcel: ["floor", "high", "shelf", "chest", "shelftop"],
};
/** How many may stand about before the older ones go into the chest. */
export const MOST = 56;

export interface Placed extends Place {
  thing: JourneyHomeThing;
  draw: Form | Model;
}

/**
 * Newest first, each to the first free place its form likes. A thing nobody can place, or over `MOST`, goes into the
 * chest under the window; but every friend keeps at least one thing in sight, so nobody's present disappears.
 */
export function arrange(things: readonly JourneyHomeThing[]): { out: Placed[]; chest: JourneyHomeThing[] } {
  const out: Placed[] = [];
  const chest: JourneyHomeThing[] = [];
  const first: JourneyHomeThing[] = [];
  const rest: JourneyHomeThing[] = [];
  const friends = new Set<string>();
  const models = new Set<Model>();
  for (const thing of things) {
    const model = modelOf(thing.name);
    const who = thing.yours ? "you" : (thing.by ?? "");
    if (model !== null && !models.has(model)) {
      models.add(model);
      out.push({ thing, draw: model, ...OWN[model] });
    } else if (friends.has(who)) rest.push(thing);
    else first.push(thing);
    friends.add(who);
  }
  const taken = (p: Triple) => (models.has("mask") && p[0] < -2.3 && p[2] === 2.62 && p[1] < 1.6) || (models.has("ring") && p[0] === 0.34 && p[1] === 0.85);
  const free = places(things.length).filter((s) => !taken(s.p));
  for (const thing of [...first, ...rest]) {
    const form = thing.form in LIKES ? thing.form : "parcel";
    let i = -1;
    if (out.length < MOST) for (const zone of LIKES[form]) if ((i = free.findIndex((s) => s.zone === zone)) >= 0) break;
    const [place] = i < 0 ? [] : free.splice(i, 1);
    if (place) out.push({ thing, draw: form, p: place.p, turn: place.turn, size: place.size });
    else chest.push(thing);
  }
  return { out, chest };
}

/** Where a thing is, to be pressed: the corners of the box around it. */
export interface Spot {
  thing: JourneyHomeThing;
  /** Its number in the mesh. */
  id: number;
  lo: [number, number, number];
  hi: [number, number, number];
}

export function buildThings(b: Build, sheetOf: PictureSheet, placed: readonly Placed[]): Spot[] {
  const spots = placed.map(({ thing, draw, p, turn, size }, i): Spot => {
    b.id = i + 1;
    const from = b.count;
    const h = hashText(thing.name);
    const askew = draw === "drawing" || draw in OWN ? 0 : (hash(h, 6) - 0.5) * 0.3;
    b.at(p, [0, turn + askew, 0], size, () => DRAW[draw](b, thing.name, h, sheetOf));
    const lo: Spot["lo"] = [9, 9, 9];
    const hi: Spot["hi"] = [-9, -9, -9];
    for (let k = from; k < b.count; k++) {
      for (const n of [0, 1, 2] as const) {
        const v = b.pos[k * 3 + n] ?? 0;
        lo[n] = Math.min(lo[n], v);
        hi[n] = Math.max(hi[n], v);
      }
    }
    return { thing, id: b.id, lo, hi };
  });
  b.id = 0;
  return spots;
}
