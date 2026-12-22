// Her: a small figure, and how she moves. Outside she has her coat on and a suitcase, and her feet keep to the
// footprints the ground draws, so a step never slides. At home (`makeHerAtHome`) it is the same figure with the
// coat off, and she can also sit on a stool, lean at a window, sleep and be glad.

import { Group, LatheGeometry, type Mesh, type Scene, type ShaderMaterial, SphereGeometry, TorusGeometry, Vector2 } from "three";
import { clamp, lerp, STEP, TAU } from "./math";
import { ball, box, cyl, lathe, pill, Shapes, tube, WHITE } from "./shapes";

const C = {
  navy: "#32477a", hair: "#3560a2", tip: "#8fd0da", skin: "#ecd6d0", cream: "#e6dccb", belly: "#bcd6de", red: "#a4402f", dark: "#2b2c40", eye: "#3b82c4", bow: "#4f9fd0",
} as const;

export const fluke = (s: Shapes, side: number, y = -0.15, z = -0.88) =>
  s.add(ball(1), C.belly, { top: C.hair, from: 0.25, to: 0.6, p: [side * 0.115, y, z], r: [0.35, side * 0.55, side * 0.1], s: [0.15, 0.022, 0.07] });

export const suitcase = (s: Shapes, x: number, y: number) =>
  s
    .add(box(0.075, 0.22, 0.32), C.red, { p: [x, y, 0] })
    .add(box(0.079, 0.026, 0.325), "#6d2b26", { p: [x, y + 0.05, 0] })
    .add(new TorusGeometry(0.04, 0.009, 5, 10, Math.PI).rotateY(Math.PI / 2), C.dark, { p: [x, y + 0.11, 0] });

function torso(): Shapes {
  return new Shapes()
    .add(lathe([[0, 0.5], [0.235, 0.5], [0.245, 0.53], [0.2, 0.74], [0.158, 0.96], [0.15, 1.06], [0.105, 1.15], [0, 1.17]]), C.navy, { s: [1, 1, 0.86] })
    .add(new TorusGeometry(0.1, 0.048, 9, 20).rotateX(Math.PI / 2), C.cream, { p: [0, 1.165, 0.008] })
    .add(tube([[0.05, 1.15, 0.1], [0.08, 1.05, 0.15], [0.09, 0.93, 0.15]], () => 0.035, 8, 6), C.cream);
}

/** Under the coat: a plain dark blue dress with short puffed sleeves, a white apron and collar, a bow. */
function dress(): Shapes {
  const s = new Shapes()
    .add(lathe([[0, 0.5], [0.225, 0.5], [0.232, 0.525], [0.19, 0.7], [0.122, 0.86], [0.128, 0.96], [0.122, 1.06], [0.07, 1.145], [0, 1.15]]), C.navy, { s: [1, 1, 0.86] })
    // the apron: the same dress a little wider, only its front
    .add(new LatheGeometry([[0.236, 0.545], [0.197, 0.7], [0.129, 0.862], [0.134, 0.96], [0.126, 1.05]].map(([x, y]) => new Vector2(x, y)), 14, -0.95, 1.9), WHITE, { s: [1, 1, 0.86] })
    .add(new TorusGeometry(0.128, 0.013, 6, 24).rotateX(Math.PI / 2), WHITE, { p: [0, 0.866, 0], s: [1, 1, 0.88] })
    .add(new TorusGeometry(0.066, 0.024, 7, 18).rotateX(Math.PI / 2), WHITE, { p: [0, 1.135, 0.012] })
    .add(cyl(0.045, 0.05, 0.1), C.skin, { p: [0, 1.17, 0] })
    .add(ball(0.016, 8, 7), C.bow, { p: [0, 1.085, 0.108] });
  for (const side of [1, -1]) {
    s.add(ball(1, 10, 8), C.bow, { p: [side * 0.036, 1.09, 0.104], r: [0, 0, side * 0.35], s: [0.034, 0.021, 0.013] })
      .add(ball(1, 10, 8), WHITE, { p: [side * 0.052, 0.885, -0.122], r: [0, 0, side * 0.5], s: [0.055, 0.03, 0.014] });
  }
  return s;
}

/**
 * `near`: at home one comes close, so she is cut finer, the locks reach up to the fringe, and the eyes are apart, so
 * that she can close them.
 */
function face(near = false): Shapes {
  const n = near ? 2 : 1;
  const s = new Shapes()
    .add(ball(0.135, 22 * n, 16 * n), C.skin, { p: [0, 0.125, 0.012], s: [1, 1.03, 0.98] })
    .add(ball(0.152, 22 * n, 16 * n), C.hair, { p: [0, 0.145, -0.02], s: [1.02, 1.02, 1] })
    .add(new SphereGeometry(0.153, 22 * n, 9 * n, 0, TAU, 0, 1.15), C.hair, { p: [0, 0.14, 0.008], r: [0.2, 0, 0] })
    .add(ball(1, 18, 16), C.tip, { top: C.hair, from: 0.05, to: 0.62, p: [0, -0.12, -0.105], s: [0.135, 0.33, 0.06] })
    .add(new TorusGeometry(0.156, 0.017, 7 * n, 24 * n, Math.PI), WHITE, { p: [0, 0.15, 0], r: [-0.15, 0, 0] })
    .add(tube([[0, 0.29, 0], [-0.01, 0.36, -0.01], [0.05, 0.39, 0], [0.095, 0.35, 0.01]], (k) => 0.011 * (1.1 - k), 10, 6), C.hair);
  for (const side of [1, -1]) {
    s.add(near ? pill(0.03, 0.31) : pill(0.026, 0.24), C.tip, { top: C.hair, from: 0.1, p: near ? [side * 0.124, 0.025, 0.056] : [side * 0.128, -0.02, 0.03], r: [near ? 0.06 : 0, 0, side * (near ? 0.03 : 0.08)] })
      .add(ball(1), C.belly, { top: C.hair, from: 0.3, to: 0.6, p: [side * 0.2, 0.15, -0.02], r: [0, side * 0.2, side * -0.28], s: [0.092, 0.024, 0.045] });
    if (!near) eye(s, side);
  }
  return s;
}
const eye = (s: Shapes, side: number) => s.add(ball(0.016, 8, 7), C.eye, { p: [side * 0.05, 0.12, 0.138], s: [0.8, 1.3, 0.4] });
/** Closed eyes: two short lines, hanging in sleep, turned up when she is glad. */
const lids = () => {
  const s = new Shapes();
  for (const side of [1, -1]) s.add(new TorusGeometry(0.017, 0.0036, 5, 10, Math.PI), "#31538f", { p: [side * 0.05, 0, 0.146], r: [0, side * 0.3, 0] });
  return s;
};

function tailOf(): Shapes {
  const fin = new Shapes().add(
    tube([[0, 0.02, 0.06], [0, -0.05, -0.16], [0, -0.2, -0.4], [0, -0.25, -0.62], [0, -0.18, -0.8]], (k) => lerp(0.125, 0.035, k ** 0.8), 26, 14),
    C.hair,
  );
  return fluke(fluke(fin, 1), -1);
}

/** Where a foot is `f` steps along: how far ahead of her, in steps, and how high (0..1). */
function stride(f: number, odd: number): { ahead: number; lift: number } {
  const i = 2 * Math.round((f - odd) / 2) + odd;
  const r = f - i;
  if (Math.abs(r) <= 0.5) return { ahead: -r, lift: 0 };
  const u = r > 0 ? r - 0.5 : r + 1.5;
  return { ahead: lerp(r > 0 ? i : i - 2, r > 0 ? i + 2 : i, u * u * (3 - 2 * u)) - f, lift: Math.sin(Math.PI * u) };
}
const legTurn = (ahead: number) => -Math.asin(clamp((ahead * STEP) / 0.6, -0.8, 0.8));

export type Pose = "walk" | "stand" | "sit";

/** Her on the snow. `skin`: the paint she is drawn with. */
export function makeHer(scene: Scene, skin: ShaderMaterial) {
  const group = new Group();
  const body = new Group();
  const head = new Group();
  const tail = new Group();
  group.add(body);
  body.add(torso().mesh(skin), head, tail);
  head.position.y = 1.2;
  head.add(face().mesh(skin));
  tail.position.set(0, 0.66, -0.12);
  tail.add(tailOf().mesh(skin));

  const limbs = [-1, 1].map((side) => {
    const leg = new Group();
    leg.position.set(side * 0.085, 0.6, 0);
    leg.add(
      new Shapes()
        .add(pill(0.05, 0.4), C.dark, { p: [0, -0.24, 0] })
        .add(cyl(0.062, 0.056, 0.2), C.cream, { p: [0, -0.46, 0] })
        .add(ball(0.062), C.cream, { p: [0, -0.55, 0.035], s: [0.95, 0.75, 1.6] })
        .mesh(skin),
    );
    const arm = new Group();
    arm.position.set(side * 0.155, 1.06, 0);
    const sleeve = new Shapes()
      .add(pill(0.044, 0.32), C.navy, { p: [side * 0.025, -0.19, 0], r: [0, 0, side * 0.12] })
      .add(ball(0.045), C.cream, { p: [side * 0.05, -0.41, 0] });
    arm.add((side > 0 ? suitcase(sleeve, 0.06, -0.58) : sleeve).mesh(skin));
    body.add(leg, arm);
    return { side, leg, arm };
  });
  scene.add(group);

  return {
    group,
    /**
     * `north`: metres north of the scene's start; `dir`: 1 northwards, -1 homewards; `glance`: 0..1, looking
     * back over her shoulder.
     */
    move(north: number, dir: 1 | -1, pose: Pose, glance: number, clock: number) {
      const f = (dir * north) / STEP;
      const sit = pose === "sit";
      for (const { side, leg, arm } of limbs) {
        // Which prints this foot takes: the odd ones are east of the line, whichever way she faces.
        const { ahead, lift } = stride(f, side > 0 === dir < 0 ? 1 : 0);
        leg.rotation.x = sit ? -1.42 - side * 0.05 : legTurn(ahead);
        leg.position.y = 0.6 + (sit ? 0 : lift * 0.085);
        arm.rotation.x = sit ? -0.35 : Math.sin(leg.rotation.x) * (side > 0 ? -0.35 : -0.75);
      }
      const sway = sit ? 0 : Math.cos(f * Math.PI);
      const breath = Math.sin(clock * 1.7);
      body.position.set(sway * 0.014, sit ? -0.49 : 0.012 + Math.abs(Math.sin(f * Math.PI)) * 0.02, 0);
      body.rotation.set(sit ? -0.06 : pose === "walk" ? 0.085 : 0.02 + breath * 0.006, 0, sway * 0.028);
      head.rotation.set(sit ? -0.12 + breath * 0.02 : -0.05, glance * 1.35, -sway * 0.02 + glance * 0.1);
      tail.rotation.set(sit ? 0.55 : Math.sin(clock * 2.1) * 0.05, Math.sin((pose === "walk" ? f * Math.PI : clock * 0.9) + 0.6) * 0.2, 0);
    },
  };
}
export type Her = ReturnType<typeof makeHer>;

export type HomePose = "walk" | "stand" | "floor" | "stool" | "window" | "sleep";

export interface HomeMove {
  pose: HomePose;
  /** How far she walked, in metres. */
  walked: number;
  /** Her head: aside, and down. */
  turn: number;
  nod: number;
  /** 1 when she was just tapped, running out to 0. */
  joy: number;
  dt: number;
  clock: number;
}

/** One posture: every number she is posed with, so that she goes from one to the next and never jumps. */
const STANCE = ["low", "lean", "thigh", "knee", "arm", "out", "tail"] as const;
type Stance = Record<(typeof STANCE)[number], number>;
const STAND: Stance = { low: 0, lean: 0.02, thigh: 0, knee: 0, arm: -0.08, out: 0.05, tail: 0 };
const POSES: Record<HomePose, Stance> = {
  walk: { ...STAND, lean: 0.06 },
  stand: STAND,
  floor: { low: -0.49, lean: -0.05, thigh: -1.62, knee: 0.38, arm: -0.62, out: -0.12, tail: 0.55 },
  stool: { low: -0.215, lean: 0.07, thigh: -1.42, knee: 1.3, arm: -1.12, out: -0.1, tail: 0.24 },
  window: { low: 0, lean: 0.1, thigh: 0, knee: 0, arm: -1.02, out: -0.2, tail: -0.05 },
  sleep: STAND,
};

/** Where her tail comes out from under the quilt and hangs over the foot of the bed; its place is the bed's end. */
function hanging(): Shapes {
  const s = new Shapes().add(
    tube([[0, 0.02, -0.5], [0, 0.07, -0.24], [0, 0.075, -0.02], [0.02, -0.05, 0.115], [0.04, -0.25, 0.13], [0.04, -0.42, 0.17]], (k) => lerp(0.105, 0.032, k ** 0.9), 30, 14),
    C.hair,
  );
  for (const side of [1, -1]) {
    s.add(ball(1), C.belly, { top: C.hair, from: 0.35, to: 0.75, p: [0.04 + side * 0.105, -0.475, 0.2], r: [0.75, 0, side * -0.42], s: [0.145, 0.022, 0.07] });
  }
  return s;
}

/** Her at home. `skin`: the same paint as outside, in the light of the room. */
export function makeHerAtHome(scene: Scene, skin: ShaderMaterial) {
  const group = new Group();
  const body = new Group();
  const head = new Group();
  const tail = new Group();
  const over = new Group();
  const torso = dress().mesh(skin);
  group.add(body);
  body.add(torso, head, tail);
  head.position.y = 1.2;
  const eyes = eye(eye(new Shapes(), 1), -1).mesh(skin);
  const shut = lids().mesh(skin);
  // so near she has a mouth too, just a short line
  const mouth = new Shapes().add(new TorusGeometry(0.013, 0.0028, 5, 10, 1.9).rotateZ(-Math.PI / 2 - 0.95), "#b98d8c", { p: [0, 0.083, 0.1425], r: [0.25, 0, 0] }).mesh(skin);
  head.add(face(true).mesh(skin), mouth, eyes, shut);
  tail.position.set(0, 0.66, -0.1);
  tail.add(tailOf().mesh(skin));
  over.add(hanging().mesh(skin));
  over.visible = false;

  const limbs = [-1, 1].map((side) => {
    const leg = new Group();
    leg.position.set(side * 0.08, 0.6, 0);
    const shin = new Group();
    shin.position.y = -0.3;
    leg.add(new Shapes().add(pill(0.047, 0.25), C.dark, { p: [0, -0.15, 0] }).mesh(skin), shin);
    shin.add(
      new Shapes()
        .add(pill(0.042, 0.2), C.dark, { p: [0, -0.1, 0] })
        .add(cyl(0.05, 0.047, 0.1), WHITE, { p: [0, -0.2, 0] })
        .add(ball(0.05), WHITE, { p: [0, -0.255, 0.03], s: [0.95, 0.8, 1.6] })
        .mesh(skin),
    );
    const arm = new Group();
    arm.position.set(side * 0.132, 1.06, 0);
    arm.add(
      new Shapes()
        .add(ball(0.07, 24, 18), C.navy, { p: [side * 0.018, -0.035, 0], s: [0.95, 1.05, 1] })
        .add(cyl(0.05, 0.048, 0.024, 24), WHITE, { p: [side * 0.022, -0.102, 0] })
        .add(pill(0.031, 0.24), C.skin, { p: [side * 0.025, -0.22, 0], r: [0, 0, side * 0.06] })
        .add(ball(0.036), C.skin, { p: [side * 0.032, -0.37, 0] })
        .mesh(skin),
    );
    body.add(leg, arm);
    return { side, leg, shin, arm };
  });
  scene.add(group, over);

  const at: Stance = { ...STAND };
  let settled = false;
  /** Everything of her that is under the quilt while she sleeps. */
  const covered: (Group | Mesh)[] = [torso, tail, ...limbs.flatMap((l) => [l.leg, l.arm])];
  return {
    group,
    head,
    /** Her tail over the foot of the bed, to be put there. */
    over,
    live({ pose, walked, turn, nod, joy, dt, clock }: HomeMove) {
      const asleep = pose === "sleep";
      const ease = settled ? 1 - Math.exp(-dt * 7) : 1;
      settled = true;
      for (const k of STANCE) at[k] = lerp(at[k], POSES[pose][k], ease);
      const glad = joy > 0 ? Math.sin(Math.min(1, joy * 1.6) * Math.PI * 0.5) : 0;
      const f = walked / STEP;
      const walks = pose === "walk";
      for (const part of covered) part.visible = !asleep;
      over.visible = asleep;
      for (const { side, leg, shin, arm } of limbs) {
        const { ahead, lift } = walks ? stride(f, side > 0 ? 1 : 0) : { ahead: 0, lift: 0 };
        const step = walks ? legTurn(ahead) : 0;
        leg.rotation.x = at.thigh * (1 + side * 0.03) + step;
        leg.position.y = 0.6 + lift * 0.05;
        shin.rotation.x = at.knee * (1 - side * 0.12) + lift * 0.35;
        arm.rotation.x = at.arm + Math.sin(step) * -0.7 - glad * 2.2;
        arm.rotation.z = side * (at.out + glad * 0.35 + 0.02 * Math.sin(clock * 1.7));
      }
      const sway = walks ? Math.cos(f * Math.PI) : 0;
      const breath = Math.sin(clock * 1.7);
      const hop = pose === "stand" || pose === "window" || walks ? Math.abs(Math.sin(joy * Math.PI * 2)) * 0.07 * joy : 0;
      if (asleep) body.position.set(0, 0, 0.006 * Math.sin(clock * 1.05));
      else body.position.set(sway * 0.012, at.low + hop + (walks ? Math.abs(Math.sin(f * Math.PI)) * 0.016 : 0), 0);
      body.rotation.set(asleep ? 0 : at.lean + breath * 0.007, 0, sway * 0.024);
      head.rotation.set(nod - 0.03 + (asleep ? 0 : breath * 0.012), turn, -sway * 0.02 - turn * 0.06);
      tail.rotation.set(at.tail + Math.sin(clock * 2.1) * 0.04, Math.sin((walks ? f * Math.PI : clock * 0.9) + 0.6) * 0.2 + Math.sin(joy * 22) * joy * 0.4, 0);
      over.rotation.set(Math.sin(clock * 0.8) * 0.03 - joy * 0.25 * Math.abs(Math.sin(joy * 9)), 0, Math.sin(clock * 0.55) * 0.05);
      const blink = clock % 4.7 < 0.13;
      shut.visible = asleep || blink || glad > 0.3;
      eyes.visible = !shut.visible;
      const up = glad > 0.3 && !asleep;
      shut.rotation.z = up ? 0 : Math.PI;
      shut.position.y = up ? 0.112 : 0.126;
    },
  };
}
export type HerAtHome = ReturnType<typeof makeHerAtHome>;
