// The forest: spruces drawn as cards for boughs (one painted picture), planted by the ground they stand on, so
// they stay put while she walks; and lumps of snow that slide off them.

import {
  BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, DoubleSide, Float32BufferAttribute, InstancedMesh, LinearMipmapLinearFilter,
  Mesh, Object3D, Points, type Scene, ShaderMaterial, type Vector3, Vector4,
} from "three";
import { AIR_GLSL, type Air } from "./air";
import type { Drifts } from "./drifts";
import { clamp, hash, lerp, path, smooth, TAU } from "./math";

type Rnd = () => number;

/** One picture: left half a bough from above, right half the curtain that hangs from it. Red is light, green is snow. */
function boughs(size: number, rnd: Rnd): CanvasTexture {
  const el = document.createElement("canvas");
  el.width = el.height = size;
  const g = el.getContext("2d") as CanvasRenderingContext2D;
  const half = size / 2;
  const k = size / 512;
  g.lineCap = "round";
  const needles = (x: number, y: number, a: number, len: number, thick: number, snow: number) => {
    const n = Math.ceil(len / (2.1 * k));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const px = x + Math.cos(a) * len * t;
      const py = y + Math.sin(a) * len * t;
      const l = (4.6 + rnd() * 3.4) * k * thick * (1 - t * 0.45);
      for (const s of [-1, 1]) {
        const q = a + s * (0.75 + rnd() * 0.35);
        g.strokeStyle = `rgb(${Math.floor(70 + rnd() * 90)},${rnd() < snow ? 235 : 0},0)`;
        g.lineWidth = (1 + rnd() * 0.5) * k;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + Math.cos(q) * l, py + Math.sin(q) * l);
        g.stroke();
      }
    }
  };
  const blob = (x: number, y: number, rx: number, ry: number, turn: number, low: number) => {
    g.fillStyle = `rgb(${Math.floor(low + rnd() * 55)},255,0)`;
    g.beginPath();
    g.ellipse(x, y, rx, ry, turn, 0, TAU);
    g.fill();
  };

  g.save();
  g.beginPath();
  g.rect(2, 0, half - 4, size);
  g.clip();
  const cx = half / 2;
  g.strokeStyle = "rgb(60,0,0)";
  g.lineWidth = 5 * k;
  g.beginPath();
  g.moveTo(cx, size);
  g.lineTo(cx, size * 0.05);
  g.stroke();
  for (let i = 0; i < 40; i++) {
    const t = i / 40;
    const y = size * (1 - t * 0.95);
    const len = half * 0.5 * Math.sin(Math.PI * clamp(0.16 + t * 0.84)) ** 0.7 * (0.7 + rnd() * 0.3);
    for (const s of [-1, 1]) {
      const a = -Math.PI / 2 + s * (1.02 - t * 0.35 + rnd() * 0.16);
      needles(cx, y, a, len, 1, 0.12);
      for (let j = 1; j < 4; j++) {
        const at = (len * j) / 4.4;
        needles(cx + Math.cos(a) * at, y + Math.sin(a) * at, a - s * 0.55, len * 0.36, 0.9, 0.1);
      }
    }
  }
  for (let i = 0; i < 170; i++) {
    const t = rnd() ** 0.8;
    const w = half * 0.27 * Math.sin(Math.PI * clamp(0.2 + t * 0.8)) + 0.01;
    const x = cx + (rnd() + rnd() - 1) * w;
    const r = (5 + rnd() * 12) * k * (1 - t * 0.4);
    blob(x, size * (1 - t * 0.9), r * 0.75, r * 1.25, ((x - cx) / w) * 0.8, 195);
  }
  g.restore();

  g.save();
  g.beginPath();
  g.rect(half + 2, 0, half - 4, size);
  g.clip();
  for (let i = 0; i < 74; i++) {
    const t = i / 74;
    const x = half + 6 * k + t * (half - 12 * k);
    const len = size * (0.3 + 0.55 * rnd()) * Math.sin(Math.PI * clamp(0.06 + (1 - t) * 0.8)) ** 0.8;
    needles(x, size * 0.09, Math.PI / 2 + (rnd() - 0.5) * 0.3, len * (i % 3 ? 0.55 : 1), 0.95, 0.02);
    if (i % 2) needles(x, size * 0.09 + len * 0.35, Math.PI / 2 + (rnd() - 0.5) * 0.9, len * 0.3, 0.8, 0.02);
  }
  for (let i = 0; i < 46; i++) {
    const r = (4 + rnd() ** 2 * 12) * k;
    blob(half + rnd() * half, size * 0.085 + rnd() * 14 * k, r * 1.6, r * 0.7, 0, 200);
  }
  g.restore();

  const t = new CanvasTexture(el);
  t.flipY = false;
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 4;
  return t;
}

interface Tree {
  tall: number;
  /** Where the boughs begin, how far apart the whorls are, how many boughs in each, how far they reach. */
  start: number;
  gap: number;
  each: number;
  reach: number;
  near: boolean;
}

/** Cards for boughs; a `uv.x` over 1 marks the trunk. */
function spruce({ tall, start, gap, each, reach, near }: Tree, rnd: Rnd): BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const nor: number[] = [];
  const ao: number[] = [];
  const idx: number[] = [];
  const put = (p: readonly number[], u: readonly number[], n: readonly number[], a: number) => {
    pos.push(...p);
    uv.push(...u);
    nor.push(...n);
    ao.push(a);
    return pos.length / 3 - 1;
  };
  const sides = near ? 9 : 5;
  const stops = near ? 7 : 4;
  const thick = 0.0135 * tall;
  for (let i = 0; i <= stops; i++) {
    const t = i / stops;
    const y = tall * t * 0.97;
    const r = thick * (1 - t * 0.93) + (i === 0 ? thick * 0.35 : 0);
    const bend = Math.sin(t * 2.2) * 0.12;
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * TAU;
      const q = put([Math.cos(a) * r + bend, y - (i ? 0 : 0.6), Math.sin(a) * r], [2 + j / sides, y / 5], [Math.cos(a), 0, Math.sin(a)], 0.8);
      const w = sides + 1;
      if (i && j) idx.push(q, q - 1, q - w, q - 1, q - w - 1, q - w);
    }
  }
  // dead twigs on the bare trunk
  if (near && start > 1.5) {
    for (let i = 0; i < 34; i++) {
      const y = 1.4 + rnd() * start;
      const a = rnd() * TAU;
      const l = 0.35 + rnd() * 1.1;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const o = [2.1, y / 5];
      const up = [0, 1, 0];
      idx.push(
        put([c * thick * 0.7, y + 0.02, s * thick * 0.7], o, up, 0.55),
        put([c * thick * 0.7, y - 0.025, s * thick * 0.7], o, up, 0.5),
        put([c * l, y - l * 0.3, s * l], o, up, 0.7),
      );
    }
  }
  for (let y = start; y < tall * 0.985; y += gap * (1 - (0.45 * y) / tall)) {
    const t = (y - start) / (tall - start);
    const n = Math.max(3, Math.round(each * (1 - t * 0.3)));
    const turn = rnd() * TAU;
    for (let b = 0; b < n; b++) {
      const a = turn + ((b + (rnd() - 0.5) * 0.5) / n) * TAU;
      const L = (reach * (1 - t) ** 0.78 + 0.28 * Math.min(1, tall / 12)) * (0.78 + rnd() * 0.4) * (t < 0.08 && tall > 10 ? 0.62 : 1);
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      const sx = -dz;
      const sz = dx;
      const fall = lerp(0.5, -0.25, t) + rnd() * 0.14;
      const w = L * (near ? 0.4 : 0.62);
      const seg = near ? 2 : 1;
      const up = 0.5 + 0.5 * t;
      const mid = (k: number): [number, number, number] => [dx * L * k, y - L * (fall * k + 0.24 * k * k - 0.16 * k * k * k), dz * L * k];
      let last: [number, number, number] | null = null;
      for (let s = 0; s <= seg; s++) {
        const k = s / seg;
        const m = mid(k);
        const dip = w * 0.25;
        const edge = lerp(0.35, 1, k) * up;
        const row: [number, number, number] = [
          put([m[0] - sx * w, m[1] - dip, m[2] - sz * w], [0.004, 1 - k], [-sx * 0.4, 0.9, -sz * 0.4], edge),
          put(m, [0.25, 1 - k], [0, 1, 0], lerp(0.3, 1, k) * up),
          put([m[0] + sx * w, m[1] - dip, m[2] + sz * w], [0.496, 1 - k], [sx * 0.4, 0.9, sz * 0.4], edge),
        ];
        if (last) {
          const p = last;
          idx.push(p[0], p[1], row[1], p[0], row[1], row[0], p[1], p[2], row[2], p[1], row[2], row[1]);
        }
        last = row;
      }
      const drop = Math.min(1.5, L * 0.52) * (near ? 0.95 : 1.5);
      const hang = [0, 1].map((k) => {
        const m = mid(0.06 + k * 0.92);
        const u = 0.504 + k * 0.49;
        return [
          put([m[0], m[1] + 0.07, m[2]], [u, 0.05], [dx * 0.2 + sx * 0.8, 0.3, dz * 0.2 + sz * 0.8], lerp(0.4, 0.95, k) * up),
          put([m[0], m[1] - drop, m[2]], [u, 0.98], [sx, -0.2, sz], lerp(0.12, 0.5, k) * up),
        ] as const;
      });
      const [p, q] = hang as [readonly [number, number], readonly [number, number]];
      idx.push(p[0], p[1], q[1], p[0], q[1], q[0]);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  g.setAttribute("ao", new Float32BufferAttribute(ao, 1));
  g.setIndex(idx);
  return g;
}

/** The young spruce and what trees are drawn with; the lone one on the field uses them too. */
export function makeSaplings(air: Air, drifts: Drifts, small: boolean, rnd: Rnd) {
  const material = new ShaderMaterial({
    side: DoubleSide,
    alphaToCoverage: true,
    uniforms: { ...air.u, bough: { value: boughs(small ? 512 : 1024, rnd) }, fine: drifts.uniforms.fine },
    vertexShader: `attribute float ao;varying vec3 w,n;varying vec2 q;varying float o,id;
void main(){
  mat4 m=modelMatrix;
  #ifdef USE_INSTANCING
  m=m*instanceMatrix;
  #endif
  vec4 p=m*vec4(position,1.);w=p.xyz;id=fract(m[3][0]*.137+m[3][2]*.311);n=mat3(m)*normal;q=uv;o=ao;gl_Position=projectionMatrix*viewMatrix*p;
}`,
    fragmentShader: `varying vec3 w,n;varying vec2 q;varying float o,id;uniform sampler2D bough,fine;${AIR_GLSL}
void main(){
  if(q.x<1.5&&distance(w,eye)<5.5)discard;
  vec3 m=normalize(n);float a=1.;vec3 c;vec3 cool=mix(amb,sunc,.25+.35*max(dot(m,sun),0.))*mix(1.,.62,wood);
  vec3 white=mix(shade,lit,.45+.35*max(dot(m,sun),0.))*mix(vec3(1.),vec3(.72,.81,.95),wood);vec2 fw=fwidth(q);
  if(q.x>1.5){
    vec2 b=vec2(q.x*2.4,q.y*1.1);float r=texture2D(fine,b).b,r2=texture2D(fine,b*vec2(2.6,1.2)+id).b;
    c=mix(vec3(.13,.13,.18),vec3(.34,.33,.40),smoothstep(.3,.75,r*.55+r2*.5))*cool*1.05;
    // snow blown against one side, in small broken patches, and a collar at the foot
    float side=dot(m,normalize(vec3(-.9,.1,.45)));float patchy=texture2D(fine,vec2(q.x*1.2+id,w.y*.14)).b*.42+texture2D(fine,vec2(q.x*3.1+id,w.y*.55)).b*.24;
    c=mix(white*.98,c,smoothstep(.0,.5,q.y*5.-.12-.5*(r2-.4)));c=mix(c,white*.92,smoothstep(.60,.72,side*.42+patchy)*.85);
  }else{
    vec4 t=texture2D(bough,q);a=t.a*(1.+.35*max(0.,log2(max(fw.x,fw.y)*512.)));if(a<.42)discard;a=clamp((a-.42)/max(fwidth(a),.001)+.5,0.,1.);
    float lum=t.r,sn=smoothstep(.35,.75,t.g);
    vec3 green=mix(vec3(.07,.125,.165),vec3(.21,.32,.36),lum)*(.85+.3*id);c=green*cool*(.55+.75*o);
    sn*=smoothstep(.12,.5,o)*mix(1.,.45,smoothstep(22.,55.,distance(w,eye))*wood);c=mix(c,white*(.62+.4*o)*(.8+.2*lum),sn);
  }
  gl_FragColor=vec4(hazed(c,w),a);
}`,
  });
  const young = spruce({ tall: 3.6, start: 0.25, gap: 0.3, each: 6, reach: 1.05, near: true }, rnd);
  return { material, young, one: () => new Mesh(young, material) };
}
export type Saplings = ReturnType<typeof makeSaplings>;

const CELL = 4.3;
const NEAR = 21;

/** Where no tree stands, whatever the grid says: a clearing she found. */
export interface Gap {
  x: number;
  z: number;
  r: number;
}

export function makeForest(scene: Scene, air: Air, drifts: Drifts, saplings: Saplings, from: number, edge: number, small: boolean, rnd: Rnd) {
  const reach = small ? 62 : 104;
  const big = (tall: number, start: number, gap: number, each: number, r: number, near: boolean) => spruce({ tall, start, gap, each, reach: r, near }, rnd);
  const kinds: [BufferGeometry, number][] = [
    [big(29, 7.4, 0.98, 5.4, 3.3, true), 110],
    [big(25, 5.6, 0.95, 5.4, 3, true), 110],
    [big(29, 7.2, 2.1, 4.4, 3.6, false), 900],
    [big(25, 5.4, 2, 4.4, 3.3, false), 900],
    [saplings.young, 130],
  ];
  const pool = kinds.map(([g, room]) => {
    const m = new InstancedMesh(g, saplings.material, room);
    m.count = 0;
    m.frustumCulled = false;
    scene.add(m);
    return m;
  });
  // a soft shadow where each trunk meets the snow
  const FEET = 400;
  const feet = new InstancedMesh(
    new CircleGeometry(1, 20).rotateX(-Math.PI / 2),
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      uniforms: air.u,
      vertexShader:
        "varying vec2 q;varying vec3 w;void main(){q=position.xz;vec4 p=instanceMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}",
      fragmentShader: `varying vec2 q;varying vec3 w;${AIR_GLSL}void main(){float r=length(q);gl_FragColor=vec4(shade*.42,(1.-smoothstep(.15,1.,r))*.5*exp(-distance(w,eye)*.03));}`,
    }),
    FEET,
  );
  feet.count = 0;
  feet.frustumCulled = false;
  feet.renderOrder = 2;
  scene.add(feet);

  let planted = "";
  const spot = new Object3D();
  return {
    /** Forget where the trees are, so the next `plant` puts them again (a clearing was found). */
    clear() {
      planted = "";
    },
    plant(her: Vector3, gaps: readonly Gap[]) {
      const shown = air.u.paper.value < 0.6;
      for (const m of [...pool, feet]) m.visible = shown;
      const cx = Math.floor(her.x / CELL);
      const cz = Math.floor(her.z / CELL);
      const key = `${cx},${cz}`;
      if (key === planted) return;
      planted = key;
      const n = pool.map(() => 0);
      let f = 0;
      const R = her.z - reach < edge + 60 ? Math.ceil(reach / CELL) : -1;
      for (let j = -R; j <= R; j++) {
        for (let i = -R; i <= R; i++) {
          const gx = cx + i;
          const gz = cz + j;
          const row = Math.round(gz - edge / CELL);
          const x = (gx + 0.12 + 0.76 * hash(gx + 71, row)) * CELL;
          const z = (gz + 0.12 + 0.76 * hash(gx, row + 313)) * CELL;
          const d = Math.hypot(x - her.x, z - her.z);
          const off = Math.abs(x - path(from - z));
          if (d > reach || hash(gx, row + 9000) > smooth(-55, 25, edge - z) * 0.84 || off < 2.1) continue;
          if (gaps.some((g) => Math.hypot(x - g.x, z - g.z) < g.r)) continue;
          const kid = hash(gx + 5, row + 77) < 0.17;
          const kind = kid ? 4 : (d < NEAR ? 0 : 2) + (hash(gx, row) > 0.5 ? 1 : 0);
          const at = n[kind] ?? 0;
          if ((kid && (d > 45 || off < 7)) || at >= (kinds[kind]?.[1] ?? 0)) continue;
          const s = kid ? 0.4 + hash(gx + 3, row) * 0.8 : 0.72 + 0.5 * hash(gx + 9, row + 4);
          const y = drifts.height(x, z);
          spot.position.set(x, y - 0.1, z);
          spot.rotation.set((hash(gx, 8) - 0.5) * 0.05, hash(gx, row + 1) * TAU, (hash(8, row) - 0.5) * 0.05);
          spot.scale.set(s, s * (0.9 + hash(gx + 2, row) * 0.25), s);
          spot.updateMatrix();
          pool[kind]?.setMatrixAt(at, spot.matrix);
          n[kind] = at + 1;
          if (d < 45 && f < FEET) {
            const q = kid ? s * 1.1 : 1.15;
            spot.position.y = y + 0.035;
            spot.rotation.set(0, 0, 0);
            spot.scale.set(q, 1, q);
            spot.updateMatrix();
            feet.setMatrixAt(f++, spot.matrix);
          }
        }
      }
      pool.forEach((m, i) => {
        m.count = n[i] ?? 0;
        m.instanceMatrix.needsUpdate = true;
      });
      feet.count = f;
      feet.instanceMatrix.needsUpdate = true;
    },
  };
}
export type Forest = ReturnType<typeof makeForest>;

/** Now and then a lump of snow slides off a bough near her. */
export function makeLumps(scene: Scene, air: Air, drifts: Drifts, scale: { value: number }, rnd: Rnd) {
  const COUNT = 260;
  const pos = new Float32Array(COUNT * 3);
  const kind = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    const a = rnd() * TAU;
    const r = Math.sqrt(rnd());
    pos.set([Math.cos(a) * r, rnd(), Math.sin(a) * r], i * 3);
    kind[i] = rnd();
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("k", new BufferAttribute(kind, 1));
  const lumps = [0, 1, 2].map(() => {
    const own = { born: { value: -99 }, spot: { value: new Vector4() } };
    const m = new Points(
      g,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ...air.u, scale, ...own },
        vertexShader: `attribute float k;uniform float time,born,scale;uniform vec4 spot;varying float a;
void main(){
  float t=time-born,core=step(k,.3),drag=.35+k*.9;float s=max(0.,t-(1.-core)*position.y*.55);
  float fall=mix(1.6*s*s/(1.+drag*s*1.4),4.9*s*s,core);float top=spot.w+position.y*1.5*core-fall*(1.-.22*core*fract(k*37.));
  float y=max(top,.05),down=step(top,.05),r=.35+s*.38*(1.-core)+down*.5;
  vec3 p=spot.xyz+vec3(position.x*r+s*.22*(1.-core),y,position.z*r);vec4 m=viewMatrix*vec4(p,1.);
  a=smoothstep(0.,.15,s)*(1.-smoothstep(2.6,5.8,t))*mix(.20,.62,core)*(1.-down*core*.8);
  gl_PointSize=clamp(scale*mix(.05+.16*k,.05+.22*k,core)/max(-m.z,.1),1.,64.);gl_Position=projectionMatrix*m;
}`,
        fragmentShader: `varying float a;uniform vec3 lit,shade;
void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(mix(shade,lit,.55)*vec3(.78,.87,1.),a*smoothstep(.5,.1,d));}`,
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = 7;
    scene.add(m);
    return { m, own };
  });
  let next = 0;
  let turn = 0;
  return {
    /** `loud`: she is where the snow falls when she talks, so it falls oftener. */
    frame(her: Vector3, loud: boolean) {
      const now = air.u.time.value;
      const deep = air.u.wood.value;
      if (deep > 0.5 && now > next) {
        next = now + (loud ? 1.2 + rnd() * 2 : 2.5 + rnd() * 5);
        const one = lumps[turn++ % lumps.length];
        const a = Math.PI + (rnd() - 0.5) * 1.1;
        const r = 3 + rnd() * (loud ? 5 : 12);
        const x = her.x + Math.sin(a) * r;
        const z = her.z + Math.cos(a) * r;
        if (one) {
          one.own.born.value = now;
          one.own.spot.value.set(x, drifts.height(x, z), z, 6 + rnd() * 5);
        }
      }
      for (const l of lumps) l.m.visible = deep > 0.3 && now - l.own.born.value < 6;
    },
  };
}
