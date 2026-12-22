// Her, small in the snow: standing, and holding a star up. Drawn once on a canvas in plain colours,
// for the shader to light.

const SIZE = 512;

const HAIR = "#2d50b4";
const TIPS = "#6fc7d6";
const NAVY = "#22315f";
const WHITE = "#e4eaf6";
const SKIN = "#c9b3b4";

type Shape = [d: string, colour: string | "hair"];

/** In a box of 100 by 100, her feet at (50, 99). She looks to the right, away from us. */
const BEHIND: Shape[] = [
  ["M46 66 C34 64 24 72 22 82 C21 89 14 92 7 88 C12 92 10 97 3 98 C13 100 20 97 24 93 C27 98 34 99 39 97 C32 95 30 91 30 87 C32 79 40 77 50 78 Z", NAVY],
  ["M46.5 82 L46 98.6 L50 98.6 L50.4 82 Z M52 82 L52.4 98.6 L56.6 98.6 L55.8 82 Z", SKIN],
  ["M45.8 93.6 L45.4 99 L50.4 99 L50.2 93.6 Z M52.2 93.6 L52.2 99 L57.6 99 L56.4 93.6 Z", NAVY],
];
const BODY: Shape[] = [
  ["M45 45 C43 54 38 68 33.5 80 C40 87 60 88 67.5 80.5 C63 68 58 54 56.5 45 Z", NAVY],
  ["M33.5 80 C40 87 60 88 67.5 80.5 L68 82.6 C60 90 40 89.4 33 82 Z", WHITE],
  ["M53.4 49 C54.4 58 54.6 70 54.8 82.2 C59 82.4 63 81.6 65.8 79.4 C62 68 58.5 56 56.6 48 Z", WHITE],
  ["M41 24 C33 32 31 46 28 56 C27 61 24 64 20.6 64.6 C27 67.6 33 65 36 60.6 C36 66 33.6 70 30.6 71.6 C38 71.6 44 66 46.6 57 C48 60 48 64 47 67 C52 62 54 54 53 42 Z", "hair"],
  ["M50 14 C40 13.6 34.5 21 35.4 30 C36 38 42 43.6 50.4 43.6 C59 43.6 65 38 65.4 30 C65.8 21 60 14.2 50 14 Z", HAIR],
  ["M58 36 C61 44 61 50 58.6 57 C63.6 52 66 43 64.4 33 Z", "hair"],
  ["M38.6 29 C31 27 23.6 30.4 17.6 37.4 C26 39.4 34.4 38.6 40.6 35 Z", NAVY],
  ["M17.6 37.4 C26 39.4 34.4 38.6 40.6 35 L39.6 33.2 C33 36.4 25 37.6 17.6 37.4 Z", WHITE],
  ["M62.4 29.6 C68.4 28 75 31 79.6 37 C72.6 38.8 66 38 61.4 35 Z", NAVY],
  ["M79.6 37 C72.6 38.8 66 38 61.4 35 L62 33.2 C67.4 36 73.4 37.2 79.6 37 Z", WHITE],
  ["M50.4 14.6 C47 7 52 2.4 60.6 4.4 C55 4.8 52.4 8.4 53.6 14.6 Z", HAIR],
  ["M36.6 21.4 C37 19 38 18.6 38.6 18.6 C39.6 15.8 41.6 15.4 42.4 15.6 C44 13 46.4 13 47.4 13.2 C49.4 11.4 51.6 11.6 53 12.8 C55 12 57 13 58 14.4 C60 14.4 61.4 16 61.8 17.4 C63.6 18 64.4 20 64.2 21.4 L62 24 C57.4 18.6 43.4 18.8 39 24 Z", WHITE],
];
const REST: Shape[] = [
  ["M45.6 46 C40.6 52 40 60 43 66.6 L47 65.4 C45.6 59 47 54 50 50 Z", NAVY],
  ["M43 66.6 L43.6 69.6 L47.2 68.4 L47 65.4 Z", SKIN],
];
const DOWN: Shape[] = [...REST, ["M56 46 C60 51 62.4 58 62 64.6 L58.4 65 C57.6 59 55.6 54 53 50 Z", NAVY], ["M58.4 65 L58.8 68.2 L62 67.6 L62 64.6 Z", SKIN]];
const UP: Shape[] = [
  ...REST,
  ["M53.6 47.4 C60 48.4 68 46.4 77.4 40.6 L79.4 44.2 C71 51 62 54.6 55 53.4 Z", NAVY],
  ["M77.4 40.6 C80.6 38.6 84.6 37.4 86 38.4 C86.4 40.6 83 43 79.4 44.2 Z", SKIN],
];

/** Where the star is over her hand: x from her middle, y up from her feet, in her heights. */
export const HAND = { x: 0.365, y: 0.66 } as const;

/** Both, side by side. */
export function figures(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE * 2;
  canvas.height = SIZE;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("no canvas");
  const hair = c.createLinearGradient(0, 38, 0, 68);
  hair.addColorStop(0, HAIR);
  hair.addColorStop(1, TIPS);
  [DOWN, UP].forEach((arms, i) => {
    c.setTransform(SIZE / 100, 0, 0, SIZE / 100, i * SIZE, 0);
    for (const [d, colour] of [...BEHIND, ...BODY, ...arms]) {
      c.fillStyle = colour === "hair" ? hair : colour;
      c.fill(new Path2D(d));
    }
  });
  return canvas;
}
