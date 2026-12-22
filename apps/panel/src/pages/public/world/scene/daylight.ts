// The colours of the hour, written as they should look on the screen. No `three` here: the page asks this
// which ink reads on the snow.

import { lerp, type Rgb, rgb, smooth } from "./math";

type Tone = string | Rgb;
/** hour, zenith, middle, low sky, low sky towards the sun, snow in light, snow in shade, light on things, light in shade, stars, cast shadow */
type Key = readonly [number, Tone, Tone, Tone, Tone, Tone, Tone, Tone, Tone, number, number];

const MIDNIGHT = ["#060b1e", "#101c40", "#293a66", "#34466f", "#6479ab", "#1d2b54", [0.42, 0.5, 0.72], [0.15, 0.2, 0.37], 1, 0.55] as const;
const KEYS: readonly Key[] = [
  [0, ...MIDNIGHT],
  [5, "#0b1430", "#1e2e5b", "#4a5a8b", "#7a7099", "#7487b8", "#2c3d6e", [0.44, 0.5, 0.7], [0.2, 0.26, 0.44], 0.8, 0.35],
  [6.8, "#3c5892", "#8ca1ca", "#c9c6dc", "#f0cdc9", "#efd8dd", "#8496c4", [1, 0.82, 0.8], [0.5, 0.57, 0.76], 0, 0.5],
  [9, "#7a9ccf", "#b2c9e7", "#e0e6f1", "#f6e5e0", "#fbf3f2", "#b0c3e3", [1.05, 1, 0.97], [0.66, 0.74, 0.9], 0, 0.7],
  [12, "#8aacda", "#bfd4ed", "#e9eff7", "#f5f2f3", "#fdfdff", "#c4d4ec", [1.08, 1.06, 1.04], [0.72, 0.79, 0.92], 0, 0.7],
  [15, "#7a9cd0", "#b2c7e5", "#e3e2ed", "#f7ddd5", "#fbede8", "#adbfe1", [1.06, 0.98, 0.92], [0.64, 0.71, 0.88], 0, 0.7],
  [16.8, "#3f568c", "#8792c1", "#c1b4cf", "#edbdb7", "#e4c4ce", "#7383b8", [0.95, 0.72, 0.7], [0.44, 0.5, 0.72], 0, 0.55],
  [18, "#1a2b5d", "#465a94", "#878cb9", "#c49fb4", "#9ba6d3", "#465b96", [0.6, 0.56, 0.74], [0.28, 0.35, 0.57], 0.22, 0.3],
  [20, "#090f2b", "#182752", "#384a7a", "#4b5683", "#677cae", "#22325f", [0.43, 0.5, 0.72], [0.16, 0.21, 0.39], 0.9, 0.5],
  [24, ...MIDNIGHT],
];

const TONES = ["zen", "midc", "low", "warmc", "lit", "shade", "sunc", "amb"] as const;

export interface Daylight extends Record<(typeof TONES)[number], Rgb> {
  stars: number;
  /** How dark a cast shadow is. */
  thrown: number;
  /** 0 by day, 1 when a window is worth lighting. */
  lamp: number;
  /** 0 by day, 1 when the moon is the light. */
  night: number;
}

/** The hour in Taipei, 0..24: her day is theirs, wherever the page is opened. Taiwan has no summer time. */
export const taipeiHour = (ms: number) => (ms / 3_600_000 + 8) % 24;

export function daylight(hour: number): Daylight {
  const at = Math.max(0, KEYS.findIndex((k) => k[0] > hour) - 1);
  const a = KEYS[at] as Key;
  const b = KEYS[at + 1] as Key;
  const k = (hour - a[0]) / (b[0] - a[0]);
  const mix = (i: number): Rgb => {
    const tone = (v: Tone) => (typeof v === "string" ? rgb(v) : v);
    const p = tone(a[i] as Tone);
    const q = tone(b[i] as Tone);
    return [lerp(p[0], q[0], k), lerp(p[1], q[1], k), lerp(p[2], q[2], k)];
  };
  return {
    ...(Object.fromEntries(TONES.map((n, i) => [n, mix(i + 1)])) as Record<(typeof TONES)[number], Rgb>),
    stars: lerp(a[9], b[9], k),
    thrown: lerp(a[10], b[10], k),
    lamp: hour < 12 ? smooth(8.5, 6, hour) : smooth(15.5, 17.6, hour),
    night: hour < 12 ? smooth(6.2, 5, hour) : smooth(18, 19.2, hour),
  };
}

const luminance = (c: Rgb) => {
  const f = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
};
export const INK = { dark: "#1c2c58", light: "#eef2fb" } as const;

/** The words on the snow: dark or light, whichever reads better at this hour. Between the trees all of it lies in the shade. */
export function inkFor(hour: number, forest: boolean): keyof typeof INK {
  const k = forest ? 0 : 0.75;
  const { lit, shade } = daylight(hour);
  const snow = luminance([lerp(shade[0], lit[0], k), lerp(shade[1], lit[1], k), lerp(shade[2], lit[2], k)]) + 0.05;
  const contrast = (ink: string) => {
    const l = luminance(rgb(ink)) + 0.05;
    return Math.max(l, snow) / Math.min(l, snow);
  };
  return contrast(INK.dark) >= contrast(INK.light) ? "dark" : "light";
}
