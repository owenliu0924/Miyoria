// Where the eye is: behind her on the way, ahead of her near home (looking back at the house), and high above
// for the map. Drag turns it, wheel and pinch go nearer or farther; all the way out is the map.

import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import type { Air } from "./air";
import type { Drifts } from "./drifts";
import { clamp, lerp, path, smooth, TAU } from "./math";

/** From this far out the map takes over. */
export const MAP_AT = 0.8;
/** The nearest and the farthest the eye goes, in metres. */
const CLOSE = 4.5;
const HIGH = 1500;
/** Between the trees there is nothing to see from farther up, short of the map. */
const FOREST_LIMIT = 0.42;

export interface Subject {
  /** What is looked at. */
  at: Vector3;
  /** Metres from the house. */
  m: number;
  home: boolean;
}

export function makeEye(canvas: HTMLElement, air: Air, drifts: Drifts, from: number, start: number, onMap: (on: boolean) => void, onTap: (x: number, y: number) => void) {
  const camera = new PerspectiveCamera(34, 1, 0.4, 26000);
  const look = { turn: 0, tip: 0, far: start };
  const want = { ...look };
  let beside = start;
  let map = false;
  /** 0 where one stands, 1 at the window of her house. */
  let visit = 0;
  let visiting = 0;
  let width = 1;
  let height = 1;

  const setMap = (on: boolean) => {
    if (on === map) return;
    map = on;
    onMap(on);
  };
  const zoom = (k: number) => {
    const limit = air.u.wood.value > 0.5 ? FOREST_LIMIT : MAP_AT - 0.02;
    if (map) {
      if (k < 0) {
        want.far = limit - 0.1;
        setMap(false);
      }
      return;
    }
    want.far += k;
    if (want.far > limit && k > 0) {
      want.far = 1;
      setMap(true);
    }
    want.far = clamp(want.far);
  };

  const fingers = new Map<number, [number, number]>();
  let pinch = 0;
  /** How far the finger went since it came down: a tap goes nowhere. */
  let dragged = 0;
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    zoom(clamp(e.deltaY, -140, 140) * 0.00042);
  };
  const down = (e: PointerEvent) => {
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    pinch = 0;
    if (fingers.size === 1) dragged = 0;
    canvas.dataset.drag = "";
  };
  const drag = (e: PointerEvent) => {
    const o = fingers.get(e.pointerId);
    if (!o) return;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    dragged += Math.hypot(e.clientX - o[0], e.clientY - o[1]);
    const [a, b] = [...fingers.values()];
    if (a && b) {
      const n = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) zoom(Math.log(pinch / n) * 0.3);
      pinch = n;
    } else if (!map) {
      want.turn -= (e.clientX - o[0]) * 0.0042;
      want.tip = clamp(want.tip + (e.clientY - o[1]) * 0.0026, -0.16, 0.7);
    }
  };
  const up = (e: PointerEvent) => {
    if (e.type === "pointerup" && fingers.size === 1 && dragged < 8) {
      const r = canvas.getBoundingClientRect();
      onTap(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    }
    fingers.delete(e.pointerId);
    pinch = 0;
    if (fingers.size === 0) delete canvas.dataset.drag;
  };
  canvas.addEventListener("wheel", wheel, { passive: false });
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", drag);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);

  const p = new Vector3();
  return {
    camera,
    look,
    size(w: number, h: number) {
      width = w;
      height = h;
      camera.aspect = w / h;
    },
    /** To the map and back to where the eye was. */
    map(on: boolean) {
      if (on === map) return;
      if (on) beside = Math.min(want.far, FOREST_LIMIT);
      want.far = on ? 1 : beside;
      setMap(on);
    },
    /** Moves towards what is wanted; `dt` seconds. */
    ease(dt: number) {
      const k = 1 - Math.exp(-dt * 5);
      for (const key of ["turn", "tip", "far"] as const) look[key] += (want[key] - look[key]) * k;
      air.u.paper.value = smooth(0.62, 0.92, look.far);
      visit += clamp(visiting - visit, -dt / 0.8, dt / 0.8);
    },
    closer(on: boolean) {
      visiting = on ? 1 : 0;
    },
    /** Turns to her window and looks closer; `big` is how much larger than life the house is drawn. */
    visit(window: Vector3, big: number) {
      if (visit === 0) return;
      const k = visit * visit * (3 - 2 * visit);
      const from = camera.quaternion.clone();
      camera.lookAt(window);
      camera.quaternion.copy(from.slerp(camera.quaternion.clone(), smooth(0, 0.7, k)));
      const near = MathUtils.radToDeg(2 * Math.atan((0.75 * big) / camera.position.distanceTo(window)));
      camera.fov = Math.exp(lerp(Math.log(camera.fov), Math.log(Math.min(near, camera.fov)), k));
      const view = camera.view;
      camera.setViewOffset(width, height, (view?.offsetX ?? 0) * (1 - k), (view?.offsetY ?? 0) * (1 - k), width, height);
      camera.updateMatrixWorld();
    },
    stand({ at, m, home }: Subject) {
      const hi = smooth(0.45, 1, look.far);
      const tall = width < height;
      const wood = air.u.wood.value;
      const d = Math.max(tall ? CLOSE * 1.35 : CLOSE, Math.exp(lerp(Math.log(CLOSE), Math.log(HIGH), look.far)) * (1 - 0.52 * wood)) * (home && tall ? 1.55 : 1);
      const tip = clamp(lerp(home ? 0.075 : 0.055, 0.74, hi) + look.tip * (1 - hi * 0.6), 0.012, 1.45);
      const leave = home ? 0 : smooth(3300, 4000, m);
      // at home from the side of the door, with its lantern and the second window
      const low = lerp(Math.PI + (home ? -0.62 : tall ? 0.13 : 0.27), TAU + 0.58, leave);
      const high = leave > 0 ? TAU + 0.1 : Math.PI * (1 - hi) + 0.1;
      const a = lerp(lerp(low, high, hi), TAU + 0.06, wood) + look.turn;
      p.copy(at);
      const flat = Math.cos(tip) * d;
      const z = p.z + Math.cos(a) * flat;
      const between = path(from - z) + 0.55 + Math.sin(a - TAU - 0.06) * flat;
      const x = lerp(p.x + Math.sin(a) * flat, between, wood);
      const y = Math.max(p.y + Math.sin(tip) * d, drifts.height(x, z) + 1.15 + 0.02 * d * (1 - hi));
      // over any drift that would stand between her and the eye
      let over = 0;
      if (d < 80) {
        for (let i = 1; i < 6; i++) {
          const k = i / 6;
          const need = drifts.height(lerp(x, p.x, k), lerp(z, p.z, k)) + 0.5;
          over = Math.max(over, (need - lerp(y, p.y - 0.4, k)) / (1 - k));
        }
      }
      camera.position.set(x, y + clamp(over, 0, 8), z);
      camera.lookAt(p);
      camera.fov = lerp(34, 38, wood);
      // right beside her she is in the middle, all of her
      const by = home ? 1 : smooth(0, 0.22, look.far);
      const aside = by * (home ? (tall ? 0 : 0.04) : tall ? 0.1 : 0.14) * width * (1 - hi) * (1 - wood * 0.4);
      const above = lerp(0.3, 1, by) * lerp(lerp(home ? -0.13 : -0.2, -0.02, hi), -0.13, wood) * height;
      camera.setViewOffset(width, height, aside, above, width, height);
      camera.updateMatrixWorld();
      air.u.eye.value.copy(camera.position);
      air.haze(camera.position.y - p.y);
    },
    /** Pixels a metre takes at one metre. */
    scale: (ratio: number) => (height * ratio) / (2 * Math.tan(MathUtils.degToRad(17))),
    dispose() {
      canvas.removeEventListener("wheel", wheel);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", drag);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
    },
  };
}
