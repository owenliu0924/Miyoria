// When everything happens, as plain functions of the seconds since a scene began: the page decides
// the clock, and a test or a screenshot can ask for any moment.
//
// No light here goes up and down faster than twice a second.

import { HAND } from "./figure";
import type { Colour, FallingStar, NightState } from "./night";

export type Stars = 0 | 3 | 4 | 5;

const COLD: Colour = [0.5, 0.76, 1];
const VIOLET: Colour = [0.58, 0.36, 1];
const GOLD: Colour = [1, 0.68, 0.24];

export const lightOf = (stars: Stars): Colour => (stars === 5 ? GOLD : stars === 4 ? VIOLET : COLD);

const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** How far `t` is from `a` to `b`, 0 to 1. */
const part = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const soft = (v: number) => v * v * (3 - 2 * v);
const out = (v: number) => 1 - (1 - v) ** 3;
const mix = (a: number, b: number, v: number) => a + (b - a) * v;
const blend = (a: Colour, b: Colour, v: number): Colour => [mix(a[0], b[0], v), mix(a[1], b[1], v), mix(a[2], b[2], v)];

/** A number from a draw's serial, so that the same draw always looks the same. */
export function seedOf(text: string): number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0) / 4294967296;
}

/** The fall, by what is best in it. */
export interface Fall {
  /** What fell, in the order the cards will be shown: the best is the last. */
  stars: readonly Stars[];
  seed: number;
}

/** Nothing falls before this: the sky waits here for the answer. */
export const APPEARS = 0.35;
const LANDS = 2.75;
/** After it lands: it lies there as it looked, and then it may turn. */
const TURNS = LANDS + 0.55;

export const bestOf = (stars: readonly Stars[]): Stars => Math.max(3, ...stars) as Stars;

/** How the best star shows itself: at once, on the way down, or only once it lies in the snow. */
function turns({ stars, seed }: Fall): { at: number; to: Colour }[] {
  const best = bestOf(stars);
  if (best === 3) return [];
  if (best === 4) return [{ at: seed < 0.4 ? APPEARS : seed < 0.7 ? 1.75 : TURNS, to: VIOLET }];
  if (seed < 0.25) return [{ at: APPEARS, to: GOLD }];
  return [
    { at: seed < 0.6 ? APPEARS : 1.6, to: VIOLET },
    { at: TURNS, to: GOLD },
  ];
}

/** The moments of a fall that can be heard: it lands, and it turns better. */
export const soundsOf = (fall: Fall): { at: number; turn: boolean }[] => [
  { at: LANDS, turn: false },
  ...turns(fall).flatMap(({ at }) => (at > APPEARS ? [{ at, turn: true }] : [])),
];

/** Seconds until the light says no more. */
export const fallSeconds = (stars: readonly Stars[]): number => (bestOf(stars) === 3 ? LANDS + 0.85 : TURNS + 0.95);

/** Seconds she takes to pick a gold star up. */
export const PICK_UP_SECONDS = 2.6;

const HER_TALL = 0.19;

/** Where things are on a screen this many times as wide as high. */
function places(aspect: number) {
  const half = aspect / 2;
  const wide = Math.min(half, 0.62);
  return { lead: { x: Math.min(0.07, wide * 0.3), y: -0.135 }, her: { x: -Math.min(0.13, wide * 0.52), y: -0.172 }, wide };
}

/** Ten lie over the field like this: across (−1 to 1), and how far off. */
const FIELD: readonly (readonly [number, number])[] = [
  [-0.78, -0.1],
  [0.72, -0.12],
  [0.34, -0.052],
  [-0.5, -0.29],
  [0.86, -0.25],
  [0.02, -0.03],
  [0.52, -0.34],
  [-0.84, -0.375],
  [0.08, -0.4],
];

const FROM = 1;
/** Down and to the left, less so on a narrow screen, where it must stay in sight. */
function headingOn(aspect: number): readonly [number, number] {
  const aside = -Math.min(0.34, places(aspect).wide * 0.55);
  return [aside, -Math.sqrt(1 - aside * aside)];
}

export function fallAt(t: number, fall: Fall, aspect: number): NightState {
  const { lead, her, wide } = places(aspect);
  const heading = headingOn(aspect);
  const best = bestOf(fall.stars);
  let colour = COLD;
  let flare = 0;
  for (const turn of turns(fall)) {
    colour = blend(colour, turn.to, soft(part(t, turn.at, turn.at + 0.32)));
    if (turn.at > APPEARS) flare += Math.sin(Math.PI * part(t, turn.at, turn.at + 0.75));
  }
  const falling = (land: { x: number; y: number }, start: number, end: number, light: number, c: Colour): FallingStar => {
    const down = part(t, start, end) ** 2.1;
    const left = (1 - down) * FROM;
    const landed = t >= end;
    const born = soft(part(t, start - 0.75, start));
    const settle = landed ? mix(1.55, 0.8, out(part(t, end, end + 0.9))) : mix(0.5, 1.15, down);
    return {
      x: land.x - heading[0] * left,
      y: land.y - heading[1] * left,
      light: light * born * settle,
      tail: 0.66 * soft(part(t, start, start + 0.6)) * (1 - soft(part(t, end, end + 0.28))),
      colour: c,
      spread: landed ? Math.max(0.0002, out(part(t, end, end + 1.7))) : 0,
    };
  };
  const rest = fall.stars.slice(0, -1).map((stars, i) => {
    const [x, y] = FIELD[i % FIELD.length] ?? [0, 0];
    const start = 1.02 + ((i * 7) % 9) * 0.11;
    return falling({ x: x * wide, y }, start, start + 1.05, stars === 3 ? 0.2 : 0.32, lightOf(stars));
  });
  const first = falling(lead, 1.25, LANDS, best === 3 ? 0.85 : 1, colour);
  first.light *= 1 + flare * (best === 5 ? 0.9 : 0.6);
  const tilt = soft(part(t, 1.0, LANDS + 0.1));
  const push = soft(part(t, LANDS + 0.2, fallSeconds(fall.stars) + 0.5));
  return {
    time: t + fall.seed * 60,
    horizon: mix(-0.66, 0.05, tilt),
    aurora: soft(part(t, 0, 0.9)) * mix(0.95, 0.75, tilt),
    tint: blend([0.2, 0.6, 0.75], colour, 0.75 * soft(part(t, 0.4, LANDS))),
    stars: [first, ...rest],
    heading,
    her: { ...her, tall: HER_TALL, holds: false },
    zoom: mix(1, 1.12, push),
    focus: [lead.x, lead.y],
    anchor: [lead.x, lead.y],
    dim: 1 - soft(part(t, 0, 0.5)),
  };
}

/** The gold star has landed: she takes it out of the snow and holds it up. */
export function pickUpAt(t: number, fall: Fall, aspect: number): NightState {
  const end = fallSeconds(fall.stars);
  const s = fallAt(end + t, fall, aspect);
  const { lead, her } = places(aspect);
  const hand = { x: her.x + HAND.x * HER_TALL, y: her.y + HAND.y * HER_TALL };
  const up = soft(part(t, 0.25, 1.2));
  const near = soft(part(t, 0.35, PICK_UP_SECONDS));
  const [first, ...rest] = s.stars as [FallingStar, ...FallingStar[]];
  return {
    ...s,
    stars: [
      {
        ...first,
        x: mix(lead.x, hand.x, up),
        y: mix(lead.y, hand.y, up) + Math.sin(Math.PI * up) * 0.05,
        light: mix(first.light, 0.5, up),
        spread: 1,
      },
      ...rest.map((r) => ({ ...r, light: r.light * (1 - near) })),
    ],
    her: { ...her, tall: HER_TALL, holds: t > 0.7 },
    zoom: mix(s.zoom, Math.min(2.6, 1.9 + aspect * 0.4), near),
    focus: [mix(lead.x, her.x + HER_TALL * 0.12, near), mix(lead.y, her.y + HER_TALL * 0.55, near)],
    anchor: [mix(lead.x, 0, near), mix(lead.y, -0.05, near)],
    dim: part(t, PICK_UP_SECONDS - 0.55, PICK_UP_SECONDS),
  };
}

/** Quiet: what lies behind the banner (no `lead`), a card in its light, or the result. */
export function restAt(t: number, aspect: number, lead: Colour | null, dim: number): NightState {
  const { her } = places(aspect);
  return {
    time: t,
    horizon: lead ? 0.05 : -0.17,
    aurora: 0.85,
    tint: lead ? blend([0.2, 0.6, 0.75], lead, 0.6) : [0.2, 0.6, 0.75],
    stars: [],
    heading: headingOn(aspect),
    // On a phone she would stand behind the words.
    her: lead || aspect < 0.9 ? null : { ...her, tall: HER_TALL, holds: false },
    zoom: 1,
    focus: [0, 0],
    anchor: [0, 0],
    dim,
  };
}

// ---- a card ---------------------------------------------------------------------------------------

export interface CardTimes {
  /** The picture in lines of light, its colours sweeping in, and going into its card. */
  lines: number;
  sweep: number;
  settle: number;
  /** When its stars land, the first at `stars`, and then its words. */
  stars: number;
  words: number;
  end: number;
}

/** Better cards take their time. */
export function cardTimes(stars: Stars): CardTimes {
  const slow = stars === 5 ? 1.4 : stars === 4 ? 1.2 : 1;
  const [lines, sweep, settle] = [0.95 * slow, 1.55 * slow, 2.15 * slow];
  const words = settle + 0.1 + stars * 0.17 + 0.1;
  return { lines, sweep, settle, stars: settle + 0.05, words, end: words + 0.35 };
}

export interface CardMoment {
  shown: number;
  lines: number;
  sweep: number;
  /** 0: over the whole screen; 1: in its card. */
  settle: number;
  /** On a wide screen, from its foot up to her face. */
  pan: number;
}

export function cardAt(t: number, stars: Stars): CardMoment {
  const at = cardTimes(stars);
  return {
    shown: soft(part(t, 0, 0.18)),
    lines: soft(part(t, 0.05, at.lines)),
    sweep: soft(part(t, at.lines * 0.82, at.sweep)),
    settle: out(part(t, at.sweep + 0.12, at.settle)),
    pan: soft(part(t, 0.1, at.sweep + 0.3)),
  };
}

/** The width of a card on a screen, leaving room for what is under it. */
export const cardWidth = (w: number, h: number): number => Math.min(w - 40, ((h - 184) * 5) / 7, 470);

/** Where the card stands: a little over the middle. */
export function cardBox(w: number, h: number) {
  const width = cardWidth(w, h);
  const height = (width * 7) / 5;
  return { x: (w - width) / 2, y: Math.max(20, (h - height) / 2 - 34), w: width, h: height };
}

/** The picture on a screen of `w` by `h`: over all of it, then into its card. */
export function frameAt({ settle, sweep, pan }: CardMoment, w: number, h: number, face: { x: number; y: number }) {
  const to = cardBox(w, h);
  const box = { x: to.x * settle, y: to.y * settle, w: mix(w, to.w, settle), h: mix(h, to.h, settle) };
  // As much of the picture as fills the box without stretching it, with her face in it.
  const shape = (box.w / box.h) * (7 / 5);
  const close = mix(1.07, 1, Math.max(sweep, settle));
  const pw = Math.min(1, shape) / close;
  const ph = Math.min(1, 1 / shape) / close;
  // A wide screen shows less than half of its height, so the look goes up along it to her face.
  const wide = w / h > 1;
  const inside = (at: number, size: number) => Math.min(1 - size, Math.max(0, at));
  const part = {
    x: inside(mix(face.x - pw / 2, 0.5 - pw / 2, settle), pw),
    y: inside(mix(mix(wide ? 1 - ph : face.y - ph * 0.4, face.y - ph * 0.4, pan), 0.5 - ph / 2, settle), ph),
    w: pw,
    h: ph,
  };
  const from = wide ? { x: 0.5, y: 0.6 } : face;
  return { box, part, from, corner: settle * to.w * 0.045 };
}

/** She holds the gold star already: what a finished picture opens with. */
export const HOLD_SECONDS = 1.7;
export function holdAt(t: number, seed: number, aspect: number): NightState {
  const s = pickUpAt(mix(1.25, PICK_UP_SECONDS, part(t, 0, HOLD_SECONDS)), { stars: [5], seed }, aspect);
  return { ...s, dim: Math.max(1 - soft(part(t, 0, 0.45)), s.dim) };
}
