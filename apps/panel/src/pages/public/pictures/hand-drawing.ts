// A picture of hers drawn as if by hand on a canvas. `rough` tries out poses in pencil while there is
// no picture yet; `handDrawing` draws a finished one: lines along its own edges, from her face
// outward, then flat washes, then the painting. Both paint any moment t (seconds), so that the page
// decides the clock and a test can jump.

export const CANVAS = { width: 720, height: 1008 } as const;
export const DRAWING_SECONDS = 13;

type Point = [number, number];
type Span = [number, number];
interface Wash {
  x: number;
  y: number;
  radius: number;
  angle: number;
  length: number;
}

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (v: number) => v * v * (3 - 2 * v);

/** The same picture is drawn the same way every time. */
function numbers(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

function layer(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("no canvas");
  return [canvas, context];
}

/** Cream paper with a little grain. */
function paperOf(w: number, h: number, random: () => number): HTMLCanvasElement {
  const [canvas, c] = layer(w, h);
  c.fillStyle = "#f3eee3";
  c.fillRect(0, 0, w, h);
  const image = c.getImageData(0, 0, w, h);
  const px = image.data;
  for (let i = 0; i < px.length; i += 4) {
    const grain = (random() - 0.5) * 11;
    for (let k = i; k < i + 3; k++) px[k] = (px[k] ?? 0) + grain;
  }
  c.putImageData(image, 0, 0);
  return canvas;
}

const AROUND: readonly Point[] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];
/** Straight on first, then the gentler turns. */
const TURNS = [0, 1, -1, 2, -2, 3, -3];
const LONGEST = 90;

/** Paths along the marked spots of a w × h grid, each spot on one path at most. */
export function pathsAlong(marked: Uint8Array, w: number, h: number): Point[][] {
  const free = Uint8Array.from(marked);
  const is = (x: number, y: number) => x > 0 && y > 0 && x < w && y < h && free[y * w + x] === 1;
  const paths: Point[][] = [];
  for (let start = 0; start < free.length; start++) {
    if (free[start] !== 1) continue;
    let x = start % w;
    let y = Math.floor(start / w);
    let heading = 0;
    const path: Point[] = [];
    while (path.length < LONGEST) {
      path.push([x, y]);
      let next: [number, number, number] | null = null;
      for (const turn of TURNS) {
        const to = (heading + turn + 8) % 8;
        const [dx, dy] = AROUND[to] ?? [0, 0];
        const step = is(x + dx * 2, y + dy * 2) ? 2 : is(x + dx, y + dy) ? 1 : 0;
        if (step > 0) {
          next = [x + dx * step, y + dy * step, to];
          break;
        }
      }
      // An edge is a few spots thick: what lies beside the path is drawn with it.
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const [nx, ny] = [x + ox, y + oy];
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && !(next && nx === next[0] && ny === next[1])) {
            free[ny * w + nx] = 0;
          }
        }
      }
      if (!next) break;
      [x, y, heading] = next;
    }
    if (path.length > 3) paths.push(path);
  }
  return paths;
}

export interface Drawing {
  /** Paints the moment `t`; where the pencil is then, if it is on the paper. */
  at(t: number): Point | null;
}

/** Draws `picture` on `canvas`; `face` is where her face is in it (0 to 1). */
export function handDrawing(canvas: HTMLCanvasElement, picture: CanvasImageSource, face: { x: number; y: number }): Drawing {
  const { width: W, height: H } = canvas;
  const page = canvas.getContext("2d");
  if (!page) throw new Error("no canvas");
  const random = numbers(7);

  const [colour, colourAt] = layer(W, H);
  colourAt.drawImage(picture, 0, 0, W, H);
  const [flat, flatAt] = layer(W, H);
  flatAt.filter = `blur(${W * 0.018}px) saturate(0.9)`;
  flatAt.drawImage(colour, -W * 0.02, -H * 0.02, W * 1.04, H * 1.04);
  const paper = paperOf(W, H, random);

  const grey = (blur: number, w: number, h: number) => {
    const [, c] = layer(w, h);
    c.filter = `grayscale(1) blur(${blur}px)`;
    c.drawImage(colour, 0, 0, w, h);
    return c.getImageData(0, 0, w, h).data;
  };
  // Pencil lies where a spot is darker than what is around it.
  const edge = (near: Uint8ClampedArray, far: Uint8ClampedArray, i: number) => ((far[i] ?? 0) - (near[i] ?? 0)) / ((far[i] ?? 0) + 24);
  const [lines, linesAt] = layer(W, H);
  {
    const near = grey(0.6, W, H);
    const far = grey(W * 0.009, W, H);
    const ink = linesAt.createImageData(W, H);
    for (let i = 0; i < near.length; i += 4) {
      ink.data[i] = 62;
      ink.data[i + 1] = 60;
      ink.data[i + 2] = 72;
      ink.data[i + 3] = clamp(edge(near, far, i) * 3.4 - 0.06) ** 0.8 * 235 * (0.8 + random() * 0.2);
    }
    linesAt.putImageData(ink, 0, 0);
  }

  const distance = (x: number, y: number) => Math.hypot(x / W - face.x, y / H - face.y);
  const [sw, sh] = [Math.round(W / 3), Math.round(H / 3)];
  const near = grey(0.8, sw, sh);
  const far = grey(3.2, sw, sh);
  const marked = Uint8Array.from({ length: sw * sh }, (_, i) => (edge(near, far, i * 4) > 0.035 ? 1 : 0));
  // Near her face first, and long lines before the small ones around them.
  const order = (p: Point[]) => {
    const [x, y] = p[p.length >> 1] ?? [0, 0];
    return distance(x, y) - Math.min(0.12, p.length / 700);
  };
  let total = 0;
  const paths = pathsAlong(marked, sw, sh)
    .map((path) => path.map(([x, y]): Point => [x * 3, y * 3]))
    .map((path) => ({ path, rank: order(path) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ path }) => {
      const from = total;
      total += path.length + 3;
      return { path, from };
    });

  const washes = (n: number, size: number, stray: number): Wash[] =>
    Array.from({ length: n }, () => {
      const [x, y] = [random() * W, random() * H];
      const wash = { x, y, radius: W * size * (0.7 + random() * 0.7), angle: -0.5 + random() * 0.5, length: W * size * (1.2 + random() * 1.6) };
      return { wash, rank: distance(x, y) + random() * stray };
    })
      .sort((a, b) => a.rank - b.rank)
      .map((w) => w.wash);
  const first = washes(110, 0.085, 0.16);
  const second = washes(150, 0.07, 0.1);
  const [brush, brushAt] = layer(128, 128);
  for (let i = 0; i < 260; i++) {
    const [r, a] = [Math.sqrt(random()) * 54, random() * 7];
    brushAt.fillStyle = `rgba(0,0,0,${0.05 + random() * 0.1})`;
    brushAt.beginPath();
    brushAt.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 4 + random() * 9, 0, 7);
    brushAt.fill();
  }

  // Masks: how much of the lines, the washes and the painting is there by now.
  const [pencil, pencilAt] = layer(W, H);
  const [wet, wetAt] = layer(W, H);
  const [paint, paintAt] = layer(W, H);
  const [through, throughAt] = layer(W, H);
  pencilAt.lineWidth = 9;
  pencilAt.lineCap = "round";
  pencilAt.lineJoin = "round";

  const pull = (from: number, to: number) => {
    for (const p of paths) {
      const i = Math.max(0, Math.floor(from - p.from) - 1);
      const j = Math.min(p.path.length - 1, Math.ceil(to - p.from));
      if (j < i || p.from > to) continue;
      pencilAt.beginPath();
      for (const [x, y] of p.path.slice(i, j + 1)) pencilAt.lineTo(x, y);
      pencilAt.stroke();
    }
  };
  /** Several brushes at once, each stroke over the time of the fourteen after it. */
  const lay = (target: CanvasRenderingContext2D, list: Wash[], from: number, to: number) => {
    list.forEach((w, i) => {
      const done = (v: number) => clamp((v * (list.length + 14) - i) / 14);
      for (let k = Math.floor(done(from) * 16); k < Math.ceil(done(to) * 16); k++) {
        const along = (k / 16 - 0.5) * w.length;
        target.save();
        target.translate(w.x + Math.cos(w.angle) * along, w.y + Math.sin(w.angle) * along);
        target.rotate(k + i);
        target.drawImage(brush, -w.radius, -w.radius, w.radius * 2, w.radius * 2);
        target.restore();
      }
    });
  };
  const show = (what: HTMLCanvasElement, mask: HTMLCanvasElement, alpha: number, mode: GlobalCompositeOperation) => {
    throughAt.globalCompositeOperation = "copy";
    throughAt.drawImage(mask, 0, 0);
    throughAt.globalCompositeOperation = "source-in";
    throughAt.drawImage(what, 0, 0);
    page.globalAlpha = alpha;
    page.globalCompositeOperation = mode;
    page.drawImage(through, 0, 0);
    page.globalAlpha = 1;
    page.globalCompositeOperation = "source-over";
  };

  const part = ([a, b]: Span, t: number) => clamp((t / DRAWING_SECONDS - a) / (b - a));
  const LINES: Span = [0, 0.42];
  const WASH: Span = [0.36, 0.66];
  const PAINT: Span = [0.58, 0.95];
  let last = 0;
  return {
    at(t) {
      if (t < last) {
        for (const c of [pencilAt, wetAt, paintAt]) c.clearRect(0, 0, W, H);
        last = 0;
      }
      pull(part(LINES, last) ** 1.5 * total, part(LINES, t) ** 1.5 * total);
      lay(wetAt, first, part(WASH, last), part(WASH, t));
      lay(paintAt, second, part(PAINT, last), part(PAINT, t));
      last = t;
      const done = smooth(clamp((t / DRAWING_SECONDS - 0.84) / 0.14));
      page.drawImage(paper, 0, 0);
      show(flat, wet, 0.85, "multiply");
      show(colour, paint, 1, "source-over");
      show(lines, pencil, (1 - done) * (1 - 0.45 * part(PAINT, t)), "multiply");
      page.globalAlpha = done;
      page.drawImage(colour, 0, 0);
      page.globalAlpha = 1;
      return null;
    },
  };
}

const POSES = [
  { x: 0.45, y: 0.34, r: 0.15, lean: -0.12 },
  { x: 0.56, y: 0.4, r: 0.13, lean: 0.16 },
  { x: 0.44, y: 0.42, r: 0.17, lean: -0.05 },
  { x: 0.6, y: 0.33, r: 0.12, lean: -0.2 },
  { x: 0.5, y: 0.36, r: 0.15, lean: 0.08 },
] as const;
/** How long one try takes, rubbed out at its end. */
export const TRY_SECONDS = 7.4;
const DRAWN_BY = 5.6;

/** The lines of a pose: the head with its middle and eye line first, then what makes it her. */
function construction(pose: (typeof POSES)[number], W: number, H: number): Point[][] {
  const [X, Y, R, lean] = [pose.x * W, pose.y * H, pose.r * W, pose.lean];
  const round = (rx: number, ry: number, from: number, to: number) =>
    Array.from({ length: 40 }, (_, i): Point => {
      const a = from + ((to - from) * i) / 39;
      const [x, y] = [Math.cos(a) * rx, Math.sin(a) * ry];
      return [X + x * Math.cos(lean) - y * Math.sin(lean), Y + x * Math.sin(lean) + y * Math.cos(lean)];
    });
  const bend = (...points: [Point, Point, Point]) => {
    const [a, b, c] = points.map(([dx, dy]): Point => [X + R * (dx - lean * dy * 1.2), Y + R * dy]) as [Point, Point, Point];
    return Array.from({ length: 30 }, (_, i): Point => {
      const t = i / 29;
      const u = 1 - t;
      return [u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], u * u * a[1] + 2 * u * t * b[1] + t * t * c[1]];
    });
  };
  return [
    round(R, R * 1.08, -1.6, 5.2),
    round(R * 1.03, R * 1.05, 0.4, 6.9),
    bend([0, -1.1], [0.12, 0], [0, 1.15]),
    bend([-1, 0.15], [0, 0.38], [1, 0.12]),
    bend([-0.05, -1.05], [-0.75, -1.7], [0.1, -1.85]),
    bend([-0.95, -0.3], [-1.9, 0], [-1.75, 0.75]),
    bend([0.95, -0.3], [1.9, 0], [1.75, 0.75]),
    bend([-0.3, 1.1], [-1.3, 1.4], [-1.5, 2.9]),
    bend([0.3, 1.1], [1.3, 1.4], [1.6, 2.9]),
    bend([-1.4, 1.9], [-2.2, 2.6], [-0.9, 3.2]),
    bend([1.4, 1.9], [2, 2.8], [0.7, 3.1]),
    bend([-1.5, 2.9], [0, 3.5], [1.6, 2.9]),
    // The headband with its frills, the fringe, the eyes, the long hair, the collar and the tail.
    round(R * 1.12, R * 1.16, -2.75, -0.4),
    ...[-2.6, -2.2, -1.8, -1.4, -1, -0.6].map((a) => bend([Math.cos(a - 0.2) * 1.12, Math.sin(a - 0.2) * 1.16], [Math.cos(a) * 1.42, Math.sin(a) * 1.44], [Math.cos(a + 0.2) * 1.12, Math.sin(a + 0.2) * 1.16])),
    bend([-0.85, -0.55], [-0.5, 0.25], [-0.42, -0.1]),
    bend([-0.42, -0.1], [-0.2, 0.2], [0.02, -0.12]),
    bend([0.02, -0.12], [0.3, 0.3], [0.45, -0.1]),
    bend([0.45, -0.1], [0.6, 0.25], [0.86, -0.5]),
    bend([-0.62, 0.32], [-0.4, 0.12], [-0.2, 0.34]),
    bend([-0.58, 0.36], [-0.42, 0.78], [-0.24, 0.38]),
    bend([0.2, 0.34], [0.42, 0.12], [0.62, 0.32]),
    bend([0.24, 0.38], [0.42, 0.78], [0.58, 0.36]),
    bend([-0.12, 0.78], [0.02, 0.88], [0.16, 0.76]),
    bend([-1, 0.2], [-1.5, 1.5], [-1.15, 2.7]),
    bend([-0.8, 0.7], [-1.1, 1.6], [-1.6, 2.5]),
    bend([1, 0.2], [1.5, 1.4], [1.2, 2.6]),
    bend([0.8, 0.7], [1.1, 1.7], [1.65, 2.3]),
    bend([-0.35, 1.15], [0, 1.6], [0.35, 1.15]),
    bend([0, 1.42], [-0.5, 1.7], [-0.4, 2.05]),
    bend([0, 1.42], [0.5, 1.7], [0.4, 2.05]),
    bend([1.5, 2.8], [2.7, 2.7], [2.55, 1.2]),
    bend([2.55, 1.2], [2.1, 0.6], [1.75, 0.75]),
    bend([2.55, 1.2], [2.95, 0.5], [3.3, 0.72]),
  ];
}

/** While there is no picture: she tries a pose, rubs it out, tries another. Goes on for ever. */
export function rough(canvas: HTMLCanvasElement): Drawing {
  const { width: W, height: H } = canvas;
  const page = canvas.getContext("2d");
  if (!page) throw new Error("no canvas");
  const paper = paperOf(W, H, numbers(7));
  const tries = POSES.map((p) => construction(p, W, H));
  const ink = (lines: Point[][], upTo: number, alpha: number): Point | null => {
    let tip: Point | null = null;
    lines.forEach((line, n) => {
      const points = line.slice(0, Math.ceil(clamp(upTo * lines.length - n) * line.length));
      if (points.length > 0 && points.length < line.length) tip = points.at(-1) ?? null;
      points.forEach(([x, y], i) => {
        const before = points[i - 1];
        if (!before) return;
        // A pencil presses harder in the middle of a stroke.
        page.globalAlpha = alpha * (0.6 + 0.28 * Math.sin(i * 0.35 + (line[0]?.[0] ?? 0)));
        page.lineWidth = 2.3 + Math.sin(i * 0.2) * 0.9;
        page.beginPath();
        page.moveTo(...before);
        page.lineTo(x, y);
        page.stroke();
      });
    });
    page.globalAlpha = 1;
    return tip;
  };
  return {
    at(t) {
      const n = Math.floor(t / TRY_SECONDS);
      const u = t % TRY_SECONDS;
      page.drawImage(paper, 0, 0);
      page.lineCap = "round";
      page.strokeStyle = "#4a4856";
      if (n > 0) ink(tries[(n - 1) % tries.length] ?? [], 1, 0.13);
      return ink(tries[n % tries.length] ?? [], u / DRAWN_BY, 1 - clamp((u - DRAWN_BY - 0.9) / 0.8) * 0.87);
    },
  };
}
