// Her: a small figure with a suitcase, and how she walks, stands and sits. Her feet keep to the footprints the
// ground draws, so a step never slides.

import { Group, type Scene, SphereGeometry, TorusGeometry } from "three";
import type { Air } from "./air";
import { clamp, lerp, STEP, TAU } from "./math";
import { ball, box, cyl, lathe, paint, pill, Shapes, tube, WHITE } from "./shapes";

const C = {
  navy: "#32477a", hair: "#3560a2", tip: "#8fd0da", skin: "#ecd6d0", cream: "#e6dccb", belly: "#bcd6de", red: "#a4402f", dark: "#2b2c40", eye: "#3b82c4",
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

function face(): Shapes {
  const s = new Shapes()
    .add(ball(0.135, 22, 16), C.skin, { p: [0, 0.125, 0.012], s: [1, 1.03, 0.98] })
    .add(ball(0.152, 22, 16), C.hair, { p: [0, 0.145, -0.02], s: [1.02, 1.02, 1] })
    .add(new SphereGeometry(0.153, 22, 9, 0, TAU, 0, 1.15), C.hair, { p: [0, 0.14, 0.008], r: [0.2, 0, 0] })
    .add(ball(1, 18, 16), C.tip, { top: C.hair, from: 0.05, to: 0.62, p: [0, -0.12, -0.105], s: [0.135, 0.33, 0.06] })
    .add(new TorusGeometry(0.156, 0.017, 7, 24, Math.PI), WHITE, { p: [0, 0.15, 0], r: [-0.15, 0, 0] })
    .add(tube([[0, 0.29, 0], [-0.01, 0.36, -0.01], [0.05, 0.39, 0], [0.095, 0.35, 0.01]], (k) => 0.011 * (1.1 - k), 10, 6), C.hair);
  for (const side of [1, -1]) {
    s.add(pill(0.026, 0.24), C.tip, { top: C.hair, from: 0.1, p: [side * 0.128, -0.02, 0.03], r: [0, 0, side * 0.08] })
      .add(ball(1), C.belly, { top: C.hair, from: 0.3, to: 0.6, p: [side * 0.2, 0.15, -0.02], r: [0, side * 0.2, side * -0.28], s: [0.092, 0.024, 0.045] })
      .add(ball(0.016, 8, 7), C.eye, { p: [side * 0.05, 0.12, 0.138], s: [0.8, 1.3, 0.4] });
  }
  return s;
}

export type Pose = "walk" | "stand" | "sit";

export function makeHer(scene: Scene, air: Air) {
  const skin = paint(air, 1);
  const group = new Group();
  const body = new Group();
  const head = new Group();
  const tail = new Group();
  group.add(body);
  body.add(torso().mesh(skin), head, tail);
  head.position.y = 1.2;
  head.add(face().mesh(skin));
  tail.position.set(0, 0.66, -0.12);
  const fin = new Shapes().add(
    tube([[0, 0.02, 0.06], [0, -0.05, -0.16], [0, -0.2, -0.4], [0, -0.25, -0.62], [0, -0.18, -0.8]], (k) => lerp(0.125, 0.035, k ** 0.8), 26, 14),
    C.hair,
  );
  tail.add(fluke(fluke(fin, 1), -1).mesh(skin));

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
        const odd = side > 0 === dir < 0 ? 1 : 0;
        const i = 2 * Math.round((f - odd) / 2) + odd;
        const r = f - i;
        let lift = 0;
        let ahead = -r;
        if (Math.abs(r) > 0.5) {
          const u = r > 0 ? r - 0.5 : r + 1.5;
          ahead = lerp(r > 0 ? i : i - 2, r > 0 ? i + 2 : i, u * u * (3 - 2 * u)) - f;
          lift = Math.sin(Math.PI * u);
        }
        leg.rotation.x = sit ? -1.42 - side * 0.05 : -Math.asin(clamp((ahead * STEP) / 0.6, -0.8, 0.8));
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
