// What she found, each where it is, and the hole she digs in the snow to sleep in. Only things she has found are
// ever given to this (`sync`), so nothing here can show one before her.

import { Group, Mesh, type Scene, ShaderMaterial, Vector3 } from "three";
import { AIR_GLSL, type Air } from "./air";
import type { Drifts } from "./drifts";
import type { Gap, Saplings } from "./forest";
import type { Ground } from "./ground";
import { fluke, suitcase } from "./her";
import { path } from "./math";
import { ball, box, cyl, paint, Shapes, tube, WHITE } from "./shapes";

const PLANK = "#6d6470";
const OLD = "#514d5e";
const BAND = "#a4402f";

/** How far a thing can be and still be part of this scene. */
const REACH = 3000;

interface Look {
  /** Metres beside her way; its middle above the snow (where its mark hangs), and how deep it stands. */
  side: number;
  mark: number;
  sink?: number;
  turn?: readonly [number, number, number];
  heap?: readonly [dx: number, dz: number, high: number, wide: number];
  build?: (s: Shapes) => void;
}

const pole = (side: number, lean: number): Look => ({
  side,
  mark: 3.5,
  sink: 0.12,
  turn: [0.03, 0.4, lean],
  heap: [0.5, 0, 0.32, 1.2],
  build: (s) =>
    s
      .add(cyl(0.045, 0.055, 3.4, 9), OLD, { p: [0, 1.4, 0] })
      .add(cyl(0.05, 0.05, 0.34, 9), BAND, { p: [0, 2.7, 0] })
      .add(ball(0.06, 10, 6), WHITE, { p: [0, 3.11, 0], s: [1, 0.6, 1] }),
});

function sledge(s: Shapes) {
  for (const z of [-0.34, 0.34]) {
    s.add(tube([[-1.1, 0.1, z], [0, 0.1, z], [0.9, 0.1, z], [1.25, 0.2, z], [1.38, 0.48, z], [1.28, 0.62, z]], () => 0.03, 30, 7), OLD);
    for (const x of [-0.8, 0, 0.7]) s.add(box(0.05, 0.28, 0.05), PLANK, { p: [x, 0.24, z] });
  }
  for (let i = 0; i < 5; i++) s.add(box(1.9, 0.03, 0.11), PLANK, { p: [-0.05, 0.39, -0.32 + i * 0.16], r: [0, (i % 2) * 0.02, 0] });
  s.add(cyl(0.022, 0.022, 0.74, 7).rotateX(Math.PI / 2), OLD, { p: [1.29, 0.61, 0] })
    .add(ball(1, 16, 8), WHITE, { p: [-0.5, 0.38, 0.05], s: [0.55, 0.12, 0.34] })
    .add(tube([[1.29, 0.6, 0.1], [1.6, 0.2, 0.3], [2.1, 0.14, 0.2], [2.7, 0.05, 0.5]], () => 0.013, 20, 5), "#8a7f7c");
}

function chair(s: Shapes) {
  for (const [x, z, h] of [[-0.2, -0.2, 0.5], [0.2, -0.2, 0.5], [-0.2, 0.2, 1.05], [0.2, 0.2, 1.05]] as const) {
    s.add(cyl(0.02, 0.024, h, 7), PLANK, { p: [x, h / 2 - 0.05, z] });
  }
  s.add(box(0.46, 0.035, 0.46), PLANK, { p: [0, 0.45, 0] })
    .add(box(0.42, 0.06, 0.02), PLANK, { p: [0, 0.95, 0.2] })
    .add(box(0.42, 0.06, 0.02), PLANK, { p: [0, 0.75, 0.2] })
    .add(ball(1, 14, 8), WHITE, { p: [0, 0.47, 0], s: [0.2, 0.07, 0.19] });
}

/** One hand of it, palm down, much too large. */
function glove(s: Shapes) {
  const wool = "#6b5a52";
  s.add(ball(1), wool, { p: [0, 0.07, 0], s: [0.17, 0.07, 0.2] }).add(cyl(0.12, 0.14, 0.2, 14).rotateX(Math.PI / 2), "#8b7767", { p: [0, 0.07, 0.25], s: [1, 0.62, 1] });
  for (let i = 0; i < 4; i++) {
    const x = -0.12 + i * 0.08;
    s.add(tube([[x, 0.08, -0.1], [x * 1.2, 0.09, -0.24], [x * 1.3, 0.06, -0.36 + Math.abs(i - 1.5) * 0.03]], () => 0.042, 8, 8), wool);
  }
  s.add(tube([[0.12, 0.07, 0.06], [0.23, 0.08, -0.02], [0.28, 0.06, -0.12]], () => 0.046, 8, 8), wool);
}

function cone(s: Shapes) {
  for (let i = 0; i < 7; i++) {
    const k = i / 6;
    const r = 0.1 * Math.sin(Math.PI * (0.22 + k * 0.74));
    s.add(cyl(r * 0.55, r, 0.05, 9), i % 2 ? "#6a4f42" : "#7d5e4d", { p: [0, 0.05 + k * 0.23, 0], r: [0, i * 0.35, 0] });
  }
}

const LOOKS: Record<string, Look> = {
  pole: pole(3.2, -0.07),
  sledge: { side: -4.6, mark: 1.3, sink: 0.42, turn: [0.1, 0.75, 0.24], heap: [-0.7, 0.3, 0.5, 1.25], build: sledge },
  crack: { side: 5, mark: 0.7 },
  "pole-2": pole(-6, 0.09),
  glove: { side: 2.1, mark: 0.7, sink: 0.02, turn: [0.15, 0.7, 0.1], heap: [0, 0, 0.22, 0.8], build: glove },
  chair: { side: 3.6, mark: 1.5, sink: 0.12, turn: [-0.05, 0.1, 0.06], heap: [0, 0.4, 0.2, 0.9], build: chair },
  cone: { side: -1.7, mark: 0.7, sink: 0.03, turn: [0.5, 0.3, 1.1], build: cone },
  "lone-tree": { side: 7, mark: 4.7, heap: [0, 0, 0.3, 1.5] },
  forest: { side: 0, mark: 9 },
  "loud-snow": { side: 2.6, mark: 1.1, heap: [0, 0, 0.45, 0.9] },
  footprints: { side: -2.4, mark: 0.8 },
  clearing: { side: 0, mark: 1.4 },
};

export interface Placed {
  id: string;
  /** Where its mark hangs. */
  at: Vector3;
  group: Group;
}

export function makeThings(scene: Scene, air: Air, drifts: Drifts, ground: Ground, saplings: () => Saplings, from: number) {
  const material = paint(air, 0.45);
  const placed = new Map<string, Placed>();
  const gaps: Gap[] = [];

  function place(id: string, km: number) {
    const look = LOOKS[id];
    const z = from - km * 1000;
    if (!look || Math.abs(z) > REACH) return;
    const x = path(km * 1000) + look.side;
    if (look.heap) drifts.heap(x + look.heap[0], z + look.heap[1], look.heap[2], look.heap[3]);
    if (id === "crack") ground.own.crackZ.value = z - 7;
    if (id === "clearing") gaps.push({ x, z, r: 15 });
    const group = new Group();
    if (look.build) {
      const s = new Shapes();
      look.build(s);
      group.add(s.mesh(material));
    }
    if (id === "lone-tree") {
      const tree = saplings().one();
      tree.scale.setScalar(1.15);
      tree.rotation.z = 0.06;
      group.add(tree);
    }
    if (id === "footprints") {
      // West of her way, off to a tree, and not a step farther.
      ground.own.strange.value.set(x - 13, z, 12.6);
      const tree = saplings().one();
      tree.scale.setScalar(2.1);
      tree.position.x = -13.9;
      group.add(tree);
    }
    if (look.turn) group.rotation.set(...look.turn);
    group.position.set(x, drifts.height(x, z) - (look.sink ?? 0), z);
    scene.add(group);
    placed.set(id, { id, group, at: new Vector3(x, drifts.height(x, z) + look.mark, z) });
  }

  return {
    placed,
    gaps,
    /** Adds what is new since the last time. Says whether anything was. */
    sync(finds: readonly { id: string; km: number }[]): boolean {
      const fresh = finds.filter((f) => !placed.has(f.id));
      const before = placed.size;
      for (const f of fresh) place(f.id, f.km);
      return placed.size > before;
    },
    frame() {
      for (const t of placed.values()) t.group.visible = air.u.paper.value < 0.6;
    },
  };
}
export type Things = ReturnType<typeof makeThings>;

/** Her snow hole: a heap of the field's own snow, a low way in with a small light behind it, the suitcase outside, a fin that did not fit. */
export function makeBurrow(scene: Scene, air: Air, drifts: Drifts, ground: Ground) {
  const material = paint(air, 1);
  const group = new Group();
  // the rim of the way in, pressed smooth, a little uneven
  const arch = [[-0.62, -0.2, 0], [-0.6, 0.2, 0.02], [-0.42, 0.56, 0], [-0.02, 0.73, -0.03], [0.4, 0.58, 0], [0.6, 0.22, 0.03], [0.63, -0.2, 0]] as const;
  const rim = new Shapes().add(tube(arch, (k) => 0.13 + 0.05 * Math.sin(k * 7), 40, 12), WHITE, { s: [1, 1, 1.5] });
  // the way through to the heap behind
  rim.add(tube([[0, -0.06, -0.02], [0, 0, -0.8], [0, 0.05, -2]], (k) => 0.64 + 0.2 * k, 16, 32), WHITE);
  const bag = suitcase(new Shapes(), 0, 0.12).mesh(material);
  bag.position.set(1.12, 0, 0.42);
  bag.rotation.set(0.05, 0.75, 0.1);
  const fins = fluke(fluke(new Shapes(), 1, 0, 0), -1, 0, 0).mesh(material);
  fins.position.set(0.12, 0.1, 0.32);
  fins.rotation.set(0.5, Math.PI, 0.12);
  fins.scale.setScalar(1.3);
  const way = new Mesh(
    ball(1, 24, 16),
    new ShaderMaterial({
      uniforms: air.u,
      vertexShader: "varying vec3 q,w;void main(){q=position;vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}",
      fragmentShader: `varying vec3 q,w;${AIR_GLSL}
void main(){
  float r=length((q.xy-vec2(.12,-.02))*vec2(1.,1.05)),beat=.95+.05*sin(time*1.4);
  vec3 c=mix(vec3(1.,.83,.55),vec3(.86,.50,.27),smoothstep(.0,.55,r));c=mix(c,vec3(.36,.24,.27),smoothstep(.5,1.,r));
  gl_FragColor=vec4(hazed(c*beat,w),1.);
}`,
    }),
  );
  way.scale.set(0.62, 0.72, 0.12);
  way.position.set(0, 0.04, -0.06);
  group.add(rim.mesh(material), way, bag, fins);
  group.rotation.y = 0.5;
  group.visible = false;
  scene.add(group);
  let dug = false;
  return {
    show(on: boolean, x: number, z: number) {
      group.visible = on;
      if (!on) {
        ground.own.glow.value.z = 0;
        return;
      }
      if (dug) return;
      dug = true;
      const floor = drifts.height(x, z);
      drifts.heap(x - 0.95, z - 1.85, 1.5, 1.35);
      drifts.heap(x - 2.9, z - 1.7, 0.5, 1.6);
      group.position.set(x, floor + 0.04, z);
      ground.own.glow.value.set(x + 0.55, z + 0.95, 0.95);
    },
  };
}
