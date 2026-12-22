// The shape of the snow: one tile of drifts used at two sizes, so the field never seems to repeat, and the
// small detail close to the eye. Built once; the height is read both here and by the ground's shader.

import {
  DataTexture, DataUtils, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, NearestFilter, RepeatWrapping, RGBAFormat,
  type TextureDataType, UnsignedByteType, Vector2, Vector4,
} from "three";
import { clamp, hash, lerp, perlin } from "./math";

const N = 512;
const TILE = 560;
const BIG = 4.7;
const TURN = 0.55;
const cT = Math.cos(TURN);
const sT = Math.sin(TURN);
/** Small heaps on top of the drifts: against the house, at a pole's foot, over her hole. */
const MOUNDS = 8;

let tile: Float32Array | null = null;
function drifts(): Float32Array {
  if (tile) return tile;
  const f = new Float32Array(N * N);
  const ridge = (n: number, e: number) => 1 - Math.sqrt(n * n + e * e);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const u = i / N;
      const v = j / N;
      const x = u + perlin(u * 2, v * 2, 2, 2, 1) * 0.1;
      const y = v + perlin(u * 3, v * 3, 3, 3, 2) * 0.055;
      f[j * N + i] =
        2.3 * ridge(perlin(x * 2, y * 5, 2, 5, 3) * 1.5, 0.26) +
        0.5 * ridge(perlin(x * 5 + 0.3, y * 13, 5, 13, 4) * 1.5, 0.25) * (0.5 + perlin(u * 2, v * 3, 2, 3, 6)) +
        0.06 * perlin(x * 17, y * 44, 17, 44, 5) -
        1.5;
    }
  }
  tile = f;
  return f;
}

function tap(field: Float32Array, u: number, v: number): number {
  const x = (u - Math.floor(u)) * N;
  const y = (v - Math.floor(v)) * N;
  const i = Math.floor(x) % N;
  const j = Math.floor(y) % N;
  const at = (a: number, b: number) => field[(b % N) * N + (a % N)] ?? 0;
  const a = x - Math.floor(x);
  return lerp(lerp(at(i, j), at(i + 1, j), a), lerp(at(i, j + 1), at(i + 1, j + 1), a), y - Math.floor(y));
}

function texture(data: Uint8Array | Uint16Array, n: number, type: TextureDataType, mip: boolean): DataTexture {
  const t = new DataTexture(data as Uint8Array<ArrayBuffer>, n, n, RGBAFormat, type);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = mip ? LinearMipmapLinearFilter : LinearFilter;
  t.generateMipmaps = mip;
  t.anisotropy = mip ? 8 : 1;
  t.needsUpdate = true;
  return t;
}

/** Wind-carved ripples (r, g), soft noise (b) and grains (a). */
function detail(): Uint8Array {
  const M = 256;
  const close = new Float32Array(M * M);
  const out = new Uint8Array(M * M * 4);
  for (let j = 0; j < M; j++) {
    for (let i = 0; i < M; i++) {
      const u = i / M;
      const v = j / M;
      const w = perlin(u * 3, v * 3, 3, 3, 7) * 0.12;
      close[j * M + i] =
        (1 - Math.abs(perlin(u * 3, (v + w) * 11, 3, 11, 8) * 1.4)) * 0.6 +
        perlin(u * 9, (v + w) * 31, 9, 31, 9) * 0.28 +
        perlin(u * 40, v * 40, 40, 40, 10) * 0.07;
    }
  }
  for (let j = 0; j < M; j++) {
    for (let i = 0; i < M; i++) {
      const q = (a: number, b: number) => close[((j + b + M) % M) * M + ((i + a + M) % M)] ?? 0;
      const o = (j * M + i) * 4;
      const u = i / M;
      const v = j / M;
      const soft = perlin(u * 4, v * 4, 4, 4, 20) * 0.42 + perlin(u * 9, v * 9, 9, 9, 21) * 0.24 + perlin(u * 21, v * 21, 21, 21, 22) * 0.14;
      out[o] = clamp((q(1, 0) - q(-1, 0)) * 1.7 + 0.5) * 255;
      out[o + 1] = clamp((q(0, 1) - q(0, -1)) * 1.7 + 0.5) * 255;
      out[o + 2] = clamp(0.5 + soft) * 255;
      out[o + 3] = hash(i, j) * 255;
    }
  }
  return out;
}

/** The snow around the metre `from` of her way. */
export function makeDrifts(from: number) {
  const field = drifts();
  const halves = new Uint16Array(N * N * 4);
  const slopes = new Uint8Array(N * N * 4);
  const cell = TILE / N;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const q = (a: number, b: number) => field[((j + b + N) % N) * N + ((i + a + N) % N)] ?? 0;
      const o = (j * N + i) * 4;
      halves[o] = DataUtils.toHalfFloat(q(0, 0));
      halves[o + 3] = DataUtils.toHalfFloat(1);
      slopes[o] = clamp(((q(1, 0) - q(-1, 0)) / (2 * cell)) * 1.1 + 0.5) * 255;
      slopes[o + 1] = clamp(((q(0, 1) - q(0, -1)) / (2 * cell)) * 1.1 + 0.5) * 255;
      slopes[o + 2] = clamp((q(4, 0) + q(-4, 0) + q(0, 4) + q(0, -4) - 4 * q(0, 0)) * 0.32 + 0.5) * 255;
      slopes[o + 3] = 255;
    }
  }
  const fine = detail();
  const grains = texture(fine, 256, UnsignedByteType, false);
  grains.magFilter = grains.minFilter = NearestFilter;

  // Another part of the tile every kilometre: small differences in `from` keep the same snow.
  const place = Math.floor(from / 1000);
  const off = new Vector2(hash(3, place) * TILE, hash(5, place) * TILE * BIG);
  const base = -(from % 1000); // so a reload some steps on finds the same drifts beside her
  const heaps: Vector4[] = Array.from({ length: MOUNDS }, () => new Vector4(0, 9e5, 0, 1));
  const heaped = { value: 0 };

  return {
    uniforms: {
      heights: { value: texture(halves, N, HalfFloatType, false) },
      grads: { value: texture(slopes, N, UnsignedByteType, true) },
      fine: { value: texture(fine, 256, UnsignedByteType, true) },
      grains: { value: grains },
      off: { value: off },
      base: { value: base },
      mounds: { value: heaps },
      heaped,
    },
    height(x: number, north: number): number {
      const z = north + base;
      let h =
        tap(field, (x + off.x) / TILE, z / TILE) +
        3.8 * tap(field, (x * cT - z * sT + off.y) / (TILE * BIG), (x * sT + z * cT) / (TILE * BIG));
      for (const m of heaps) h += m.z * Math.exp(-((x - m.x) ** 2 * 0.45 + (north - m.y) ** 2) / (m.w * m.w));
      return h;
    },
    /** A heap of `high` metres over about `wide`. Past the last one nothing is added. */
    heap(x: number, z: number, high: number, wide: number): Vector4 | null {
      const m = heaps[heaped.value];
      if (!m) return null;
      heaped.value += 1;
      return m.set(x, z, high, wide);
    },
  };
}
export type Drifts = ReturnType<typeof makeDrifts>;

const f = (v: number) => v.toFixed(6);
const HALF = (0.5 / N).toFixed(7);
const WIDE = (TILE * BIG).toFixed(1);
/** `land(p)`: the height at a place, as `height` above; `drift(p)`: without the heaps. `tilt(p)`: its slope (needs `grads` and `eye`). */
export const LAND_GLSL = `uniform sampler2D heights;uniform vec2 off;uniform float base;uniform vec4 mounds[${MOUNDS}];uniform int heaped;
vec2 tileA(vec2 p){p.y+=base;return vec2(p.x+off.x,p.y)/${TILE}.+${HALF};}
vec2 tileB(vec2 p){p.y+=base;return vec2(p.x*${f(cT)}-p.y*${f(sT)}+off.y,p.x*${f(sT)}+p.y*${f(cT)})/${WIDE}+${HALF};}
float drift(vec2 p){return texture2D(heights,tileA(p)).r+3.8*texture2D(heights,tileB(p)).r;}
float land(vec2 p){
  float h=drift(p);
  for(int i=0;i<${MOUNDS};i++){if(i>=heaped)break;vec2 d=p-mounds[i].xy;h+=mounds[i].z*exp(-(d.x*d.x*.45+d.y*d.y)/(mounds[i].w*mounds[i].w));}
  return h;
}`;
export const TILT_GLSL = `uniform sampler2D grads;
vec2 tilt(vec2 p,float height){
  vec2 a=(texture2D(grads,tileA(p)).rg-.5)/1.1;vec2 b=(texture2D(grads,tileB(p)).rg-.5)/1.1*${f(3.8 / BIG)};
  a*=1.-.55*smoothstep(.4,1.6,max(fwidth(p.x),fwidth(p.y))*step(60.,eye.y-height));
  vec2 g=a+vec2(b.x*${f(cT)}+b.y*${f(sT)},-b.x*${f(sT)}+b.y*${f(cT)});
  for(int i=0;i<${MOUNDS};i++){if(i>=heaped)break;vec2 d=p-mounds[i].xy;float r=mounds[i].w*mounds[i].w;g+=-2.*vec2(d.x*.45,d.y)/r*mounds[i].z*exp(-(d.x*d.x*.45+d.y*d.y)/r);}
  return g;
}`;
