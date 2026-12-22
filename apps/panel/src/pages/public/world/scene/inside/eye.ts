// Where one looks into the room from: a corner where the walls were lifted off. Dragging turns it, but never behind
// the walls that stand; nearer it follows her. However it is turned, the whole room is in the picture before one
// goes nearer: on a phone one stands higher and more in front, where the room is narrow and deep.

import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import { clamp, HOUSE, lerp, smooth } from "../math";
import type { RoomAir } from "./light";
import { X, Z } from "./room";

/** The corners of what has to be in the picture. */
const CORNERS = [
  [-X, -0.05, Z], [X, -0.05, Z], [X, -0.05, -Z], [-X - 0.2, HOUSE.wall + 0.3, Z], [X + 0.25, HOUSE.wall + 0.1, -Z], [-X - 0.25, HOUSE.wall + 0.2, -Z], [0, HOUSE.ridge + 0.35, -Z],
].map(([x = 0, y = 0, z = 0]) => new Vector3(x, y, z));
/** How near one may go, and how far to each side and up and down. */
const NEAREST = 6;
const ASIDE = 0.62;
const LOW = 0.24;
const HIGH = 1.12;
/** What the words at the foot take, in pixels. */
const FOOT = 74;

export function makeRoomEye(canvas: HTMLElement, air: RoomAir, onTap: (x: number, y: number) => void) {
  const camera = new PerspectiveCamera(26, 1, 0.4, 140);
  const rest = { az: Math.PI / 4, el: 0.5 };
  const look = { ...rest, zoom: 1 };
  const want = { ...look };
  const mid = new Vector3(0, 1.4, 0);
  const dir = new Vector3();
  const v = new Vector3();
  const target = new Vector3();
  const side = new Vector3();
  const up = new Vector3();
  let width = 1;
  let height = 1;

  /** From how far, and how much to the side and up, the room just fills the picture as it is turned now. */
  function filling(): { far: number; x: number; y: number } {
    const tan = Math.tan(MathUtils.degToRad(camera.fov / 2));
    const wide = tan * (width / height) * (width > 700 ? 0.94 : 0.985);
    const tall = tan * (1 - (FOOT + (width > 700 ? 34 : 60)) / height);
    side.set(dir.z, 0, -dir.x).normalize();
    up.crossVectors(dir, side);
    let lo = 4;
    let hi = 70;
    let x = 0;
    let y = 0;
    for (let i = 0; i < 22; i++) {
      const far = (lo + hi) / 2;
      // Each corner says how far the eye may stand to either side of it.
      let [l, r, b, t] = [-1e9, 1e9, -1e9, 1e9];
      for (const c of CORNERS) {
        v.copy(c).sub(mid);
        const d = far - v.dot(dir);
        const px = v.dot(side);
        const py = v.dot(up);
        l = Math.max(l, px - d * wide);
        r = Math.min(r, px + d * wide);
        b = Math.max(b, py - d * tall);
        t = Math.min(t, py + d * tall);
      }
      if (l <= r && b <= t) {
        hi = far;
        x = (l + r) / 2;
        y = (b + t) / 2;
      } else lo = far;
    }
    return { far: hi, x, y };
  }

  const nudge = (dx: number, dy: number) => {
    want.az = clamp(want.az - dx * 0.005, Math.max(0.06, rest.az - ASIDE), Math.min(Math.PI / 2 - 0.06, rest.az + ASIDE));
    want.el = clamp(want.el + dy * 0.004, LOW, HIGH);
  };
  const closer = (k: number) => {
    want.zoom = clamp(want.zoom * k, 1, NEAREST);
  };

  const fingers = new Map<number, [number, number]>();
  let apart = 0;
  /** How far the finger went since it came down: a tap goes nowhere. */
  let dragged = 0;
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    closer(Math.exp(clamp(e.deltaY, -140, 140) * -0.0014));
  };
  const down = (e: PointerEvent) => {
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    dragged = fingers.size === 1 ? 0 : 99;
    apart = 0;
    canvas.dataset.drag = "";
  };
  const drag = (e: PointerEvent) => {
    const o = fingers.get(e.pointerId);
    if (!o) return;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    const [a, b] = [...fingers.values()];
    if (a && b) {
      const n = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (apart > 0 && n > 0) closer(n / apart);
      apart = n;
      return;
    }
    dragged += Math.hypot(e.clientX - o[0], e.clientY - o[1]);
    if (dragged > 6) nudge(e.clientX - o[0], e.clientY - o[1]);
  };
  const lift = (e: PointerEvent) => {
    if (e.type === "pointerup" && fingers.size === 1 && dragged <= 6) onTap(e.clientX, e.clientY);
    fingers.delete(e.pointerId);
    apart = 0;
    if (fingers.size === 0) delete canvas.dataset.drag;
  };
  canvas.addEventListener("wheel", wheel, { passive: false });
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", drag);
  canvas.addEventListener("pointerup", lift);
  canvas.addEventListener("pointercancel", lift);

  return {
    camera,
    look,
    want,
    size(w: number, h: number) {
      const tall = h > w * 1.1;
      if (width === 1 || tall !== height > width * 1.1) {
        rest.az = tall ? 0.3 : Math.PI / 4;
        rest.el = tall ? 0.92 : 0.47;
        Object.assign(want, rest);
        Object.assign(look, rest);
      }
      width = w;
      height = h;
      camera.fov = tall ? 34 : 26;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    },
    /** Moves towards what is wanted and looks; `her`: what one goes nearer to. */
    see(dt: number, her: Vector3) {
      const k = 1 - Math.exp(-dt * 9);
      for (const key of ["az", "el", "zoom"] as const) look[key] = lerp(look[key], want[key], k);
      // nearer one comes down to her, or her hair would hide her face
      const el = look.el * lerp(1, 0.5, smooth(1.4, 3.6, look.zoom));
      dir.set(Math.sin(look.az) * Math.cos(el), Math.sin(el), Math.cos(look.az) * Math.cos(el));
      const { far, x, y } = filling();
      // the picture's middle is lifted by half of what the words take
      const d = far / look.zoom;
      const foot = (FOOT / 2 / height) * 2 * d * Math.tan(MathUtils.degToRad(camera.fov / 2));
      target.copy(mid).addScaledVector(side, x).addScaledVector(up, y);
      target.lerp(her, smooth(1, 2.4, look.zoom)).addScaledVector(up, -foot);
      camera.position.copy(target).addScaledVector(dir, d);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      air.u.eye.value.copy(camera.position);
    },
    /** Pixels a metre takes at one metre. */
    scale: (ratio: number) => (height * ratio) / (2 * Math.tan(MathUtils.degToRad(camera.fov / 2))),
    dispose() {
      canvas.removeEventListener("wheel", wheel);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", drag);
      canvas.removeEventListener("pointerup", lift);
      canvas.removeEventListener("pointercancel", lift);
    },
  };
}
