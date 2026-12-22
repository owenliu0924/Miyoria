// The room is one mesh: every shape in it is added to a `Build`, with its colours, a place on the sheet of pictures,
// the number of the thing it belongs to and how much it glows. Plain shapes come from the outside's `shapes.ts`;
// here are the ones only a room needs, cut finely enough for the soft light kept at every corner.

import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, CylinderGeometry, Euler, Float32BufferAttribute, LatheGeometry, Matrix3, Matrix4, PlaneGeometry, Quaternion,
  TorusGeometry, Uint16BufferAttribute, Uint32BufferAttribute, Vector2, Vector3,
} from "three";
import { clamp, lerp, type Rgb, rgb, smooth, TAU } from "../math";

export type Triple = readonly [number, number, number];
/** A place on the sheet: u0, v0, u1, v1. */
export type Rect = readonly [number, number, number, number];
/** Anything that takes no part in the soft light (the lantern itself, the small bulbs). */
export const APART = -1;

interface Add {
  p?: Triple;
  r?: Triple;
  s?: Triple | number;
  /** A second colour at the top. */
  top?: string;
  /** 0..1 burns; -1 is the stove's own iron, which its fire does not light. */
  glow?: number;
  rect?: Rect;
  /** The colour by the place on the shape, before it is put anywhere. */
  tint?: (x: number, y: number, z: number, nx: number, ny: number) => string;
}

const placed = (p: Triple, r: Triple | null | undefined, s: Triple | number | undefined) =>
  new Matrix4().compose(
    new Vector3(...p),
    new Quaternion().setFromEuler(new Euler(...(r ?? [0, 0, 0]))),
    typeof s === "number" ? new Vector3(s, s, s) : new Vector3(...(s ?? [1, 1, 1])),
  );

export class Build {
  readonly pos: number[] = [];
  readonly uv: number[] = [];
  readonly #nor: number[] = [];
  readonly #col: number[] = [];
  readonly #info: number[] = [];
  readonly #idx: number[] = [];
  #at = new Matrix4();
  /** What is added now belongs to this thing; 0 is the room itself. */
  id = 0;

  get count(): number {
    return this.pos.length / 3;
  }

  /** Everything added inside `fn` stands at `p`, turned by `r`, sized by `s`. */
  at(p: Triple, r: Triple | null, s: Triple | number, fn: () => void): this {
    const before = this.#at;
    this.#at = before.clone().multiply(placed(p, r, s));
    fn();
    this.#at = before;
    return this;
  }

  add(g: BufferGeometry, color: string, o: Add = {}): this {
    const P = g.getAttribute("position");
    const N = g.getAttribute("normal");
    const U = g.getAttribute("uv");
    const own = g.getAttribute("color");
    const base = this.count;
    const m = this.#at.clone().multiply(placed(o.p ?? [0, 0, 0], o.r, o.s));
    const turn = new Matrix3().getNormalMatrix(m);
    const v = new Vector3();
    g.computeBoundingBox();
    const low = g.boundingBox?.min.y ?? 0;
    const tall = (g.boundingBox?.max.y ?? 0) - low || 1;
    const a = rgb(color);
    const b = o.top ? rgb(o.top) : a;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i);
      const y = P.getY(i);
      const z = P.getZ(i);
      const k = smooth(0, 1, (y - low) / tall);
      const c: Rgb = own
        ? [own.getX(i), own.getY(i), own.getZ(i)]
        : o.tint
          ? rgb(o.tint(x, y, z, N.getX(i), N.getY(i)))
          : [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
      this.#col.push(...c);
      v.set(x, y, z).applyMatrix4(m);
      this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(N, i).applyMatrix3(turn).normalize();
      this.#nor.push(v.x, v.y, v.z);
      if (o.rect && U) this.uv.push(lerp(o.rect[0], o.rect[2], U.getX(i)), lerp(o.rect[1], o.rect[3], U.getY(i)));
      else this.uv.push(0.999, 0.999); // the sheet's white corner
      this.#info.push(this.id, o.glow ?? 0);
    }
    if (g.index) for (const i of g.index.array) this.#idx.push(base + i);
    else for (let i = 0; i < P.count; i++) this.#idx.push(base + i);
    g.dispose();
    return this;
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new Float32BufferAttribute(this.#nor, 3));
    g.setAttribute("color", new BufferAttribute(new Uint8Array(this.#col.map((c) => Math.round(clamp(c) * 255))), 3, true));
    g.setAttribute("uv", new Float32BufferAttribute(this.uv, 2));
    g.setAttribute("info", new Float32BufferAttribute(this.#info, 2));
    g.setIndex(this.count > 65535 ? new Uint32BufferAttribute(this.#idx, 1) : new Uint16BufferAttribute(this.#idx, 1));
    return g;
  }
}

export function geo(pos: number[], idx: number[], nor?: number[] | null, uv?: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  if (uv) g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  if (nor) g.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  else g.computeVertexNormals();
  return g;
}

/** How coarsely long sides are cut: more so on a phone. */
export const detail = { coarse: 1 };

/** A box with softened edges. `step`: how finely its long sides are cut, for the soft light; 0 is not at all. */
export function block(w: number, h: number, d: number, soft = 0.012, step = 0): BufferGeometry {
  const size: Triple = [w, h, d];
  const half: Triple = [w / 2, h / 2, d / 2];
  const r = Math.min(soft, w / 2.01, h / 2.01, d / 2.01);
  const cuts = (l: number) => {
    const n = step ? Math.max(1, Math.round((l - 2 * r) / (step * detail.coarse))) : 1;
    const a = [-l / 2, -l / 2 + r];
    for (let i = 1; i < n; i++) a.push(-l / 2 + r + ((l - 2 * r) * i) / n);
    a.push(l / 2 - r, l / 2);
    return a;
  };
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const sides = [[0, 2, 1], [1, 0, 2], [2, 0, 1]] as const;
  for (const [ax, u, v] of sides) {
    const U = cuts(size[u]);
    const V = cuts(size[v]);
    for (const s of [-1, 1]) {
      const base = pos.length / 3;
      for (const b of V) {
        for (const a of U) {
          const p: [number, number, number] = [0, 0, 0];
          p[ax] = s * half[ax];
          p[u] = a;
          p[v] = b;
          const i = p.map((x, k) => clamp(x, -(half[k] ?? 0) + r, (half[k] ?? 0) - r));
          const e = p.map((x, k) => x - (i[k] ?? 0));
          const l = Math.hypot(...e) || 1;
          for (let k = 0; k < 3; k++) {
            pos.push((i[k] ?? 0) + ((e[k] ?? 0) / l) * r);
            nor.push((e[k] ?? 0) / l);
          }
          uv.push((a + half[u]) / size[u], (b + half[v]) / size[v]);
        }
      }
      const flip = (ax === 2) !== s > 0;
      for (let j = 0; j < V.length - 1; j++) {
        for (let i = 0; i < U.length - 1; i++) {
          const a = base + j * U.length + i;
          const c = a + U.length;
          if (flip) idx.push(a, c, a + 1, a + 1, c, c + 1);
          else idx.push(a, a + 1, c, a + 1, c + 1, c);
        }
      }
    }
  }
  return geo(pos, idx, nor, uv);
}

/** A surface from `f(u, v)`, both 0..1. */
export function sheet(nu: number, nv: number, f: (u: number, v: number) => Triple): BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const uv: number[] = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      pos.push(...f(i / nu, j / nv));
      uv.push(i / nu, j / nv);
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      const c = a + nu + 1;
      idx.push(a, a + 1, c, a + 1, c + 1, c);
    }
  }
  return geo(pos, idx, null, uv);
}

function flip(g: BufferGeometry) {
  const a = g.index?.array;
  if (a) for (let i = 0; i < a.length; i += 3) [a[i], a[i + 1]] = [a[i + 1] ?? 0, a[i] ?? 0];
  const n = g.getAttribute("normal").array;
  for (let i = 0; i < n.length; i++) n[i] = -(n[i] ?? 0);
}

/** Turns a surface to face away from `c`. */
export function away(g: BufferGeometry, c: Triple): BufferGeometry {
  const P = g.getAttribute("position");
  const N = g.getAttribute("normal");
  let s = 0;
  for (let i = 0; i < P.count; i++) s += (P.getX(i) - c[0]) * N.getX(i) + (P.getY(i) - c[1]) * N.getY(i) + (P.getZ(i) - c[2]) * N.getZ(i);
  if (s < 0) flip(g);
  return g;
}

export const ring = (R: number, r: number, a = 8, b = 28, arc = TAU) => new TorusGeometry(R, r, a, b, arc);
export const card = (w: number, h: number) => new PlaneGeometry(w, h);
export const rod = (t: number, b: number, h: number, n = 14) => new CylinderGeometry(t, b, h, n);
/** Turned on a wheel from [out, up] points; they run from the bottom up, and inwards. */
export const turned = (pts: readonly (readonly [number, number])[], n = 26) => new LatheGeometry(pts.map((p) => new Vector2(...p)), n);

/** A flat band or a cord through `points`: [wide, thick] along it. */
export function band(points: readonly Triple[], size: (k: number) => readonly [number, number], seg = 24, sides = 10): BufferGeometry {
  const curve = new CatmullRomCurve3(points.map((p) => new Vector3(...p)));
  const up = new Vector3(0, 1, 0);
  const t = new Vector3();
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const g = sheet(sides, seg, (u, v) => {
    curve.getPointAt(v, c);
    curve.getTangentAt(v, t);
    a.crossVectors(up, t).normalize();
    b.crossVectors(t, a);
    const [w, h] = size(v);
    c.addScaledVector(a, Math.cos(u * TAU) * w).addScaledVector(b, Math.sin(u * TAU) * h);
    return [c.x, c.y, c.z];
  });
  // Which way is out: seen from the middle of the ring half way along.
  const half = Math.floor(seg / 2);
  const P = g.getAttribute("position");
  const N = g.getAttribute("normal");
  curve.getPointAt(half / seg, c);
  let s = 0;
  for (let i = half * (sides + 1); i < half * (sides + 1) + sides; i++) s += (P.getX(i) - c.x) * N.getX(i) + (P.getY(i) - c.y) * N.getY(i) + (P.getZ(i) - c.z) * N.getZ(i);
  if (s < 0) flip(g);
  return g;
}
