// Her room as a picture that moves (`/world?in`), beside the snowfield of `../index.ts` and like it: it is given the
// journey and draws what that says of her house. The page loads it on demand, as a chunk of its own.

import { Box3, ColorManagement, LinearSRGBColorSpace, Mesh, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from "three";
import type { Journey } from "@miyoria/contracts/api";
import { isOut } from "../../journey";
import { taipeiHour } from "../daylight";
import { makeHerAtHome, type HomePose } from "../her";
import { clamp, lerp, TAU } from "../math";
import { letGo } from "../release";
import { makeDots, makeGlows, makePanes, makeSnow } from "./around";
import { bake } from "./bake";
import { Build, detail } from "./build";
import { makeRoomEye } from "./eye";
import { herPaint, makeRoomAir, roomPaint } from "./light";
import { BED, buildRoom, CHEST, LIGHTS, STOOL } from "./room";
import { makeSheet } from "./sheet";
import { arrange, buildThings, type Spot } from "./things";

/** What can be pressed in the room beside the presents, which go by their own ids. */
export const CHEST_MARK = "chest";

export interface RoomOptions {
  /** A narrow screen or a phone: coarser shapes, fewer pixels. */
  small: boolean;
  /** What she does now: 「在看窗外」. */
  onDoing: (line: string) => void;
  /** A present's id, `CHEST_MARK`, or `null` for nothing. */
  onPick: (id: string | null) => void;
  /** One is near enough that the words lie on wood and not on snow. */
  onNear: (near: boolean) => void;
  onLost: () => void;
}
export interface RoomScene {
  update(journey: Journey): void;
  /** Lifts this present a little and holds it in the light; `null` puts it back. */
  hold(id: string | null): void;
  /** Where that is on the page now, in CSS pixels of the window. */
  placeOf(id: string): { x: number; y: number; width: number; height: number } | null;
  /** The older things, which no longer have a place of their own. */
  stowed(): readonly string[];
  info(): { frames: number; calls: number; triangles: number; corners: number; ratio: number; built: number };
  dispose(): void;
}

interface Stand {
  p: readonly [number, number];
  y: number;
  /** The way she faces, and how she turns her head there, one after the other. */
  face: number;
  gaze: readonly number[];
  pose: HomePose;
  say: string;
  /** For how many seconds. */
  stay: number;
  /** On the way there from the middle of the room. */
  via?: readonly (readonly [number, number])[];
}
const HUB = [-0.3, -0.75] as const;
const STANDS = {
  stove: { p: [STOOL.x, STOOL.z + 0.02], y: 0, face: -1.28, pose: "stool", say: "在爐子旁邊取暖", gaze: [-0.25, 0.75, 0.2], stay: 18, via: [[-0.42, -1.25]] },
  window: { p: [-0.2, -2.4], y: 0, face: 2.72, pose: "window", say: "在看窗外", gaze: [0.1, -0.75, -0.2], stay: 16, via: [[0.12, -1.6]] },
  floor: { p: [0.02, 0.74], y: 0.092, face: 0.72, pose: "floor", say: "坐在地上", gaze: [0.05, 0.45, -0.35], stay: 16 },
  shelf: { p: [-1.52, -0.75], y: 0, face: -1.3, pose: "stand", say: "在看朋友送的東西", gaze: [0.5, -0.2, 0.9], stay: 10 },
  door: { p: [-1.6, 1.7], y: 0.024, face: -0.9, pose: "stand", say: "在想要不要出門", gaze: [0.7, 0.2], stay: 8, via: [[-1.2, 0.35], [-1.35, 1.1]] },
  bed: { p: [0.86, -1.75], y: 0, face: 1.57, pose: "stand", say: "要睡了", gaze: [0], stay: 0.4, via: [[0.5, -1.2]] },
} satisfies Record<string, Stand>;
type StandName = keyof typeof STANDS;
const DAY: readonly StandName[] = ["stove", "window", "floor", "shelf", "door"];
const PACE = 0.62;

/** How the room stands: she is up, in bed, or gone. */
type Mode = "up" | "asleep" | "out";
const modeOf = (j: Journey): Mode => (isOut(j) ? "out" : j.sleeping ? "asleep" : "up");

const turned = (from: number, to: number) => {
  const d = (to - from) % TAU;
  return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d;
};

/** Throws where there is no WebGL. */
export function mountRoom(canvas: HTMLCanvasElement, first: Journey, o: RoomOptions): RoomScene {
  ColorManagement.enabled = false; // colours are written as they should look
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = LinearSRGBColorSpace;
  let ratio = Math.min(window.devicePixelRatio || 1, o.small ? 1.5 : 2);
  detail.coarse = o.small ? 1.5 : 1;

  const scene = new Scene();
  const air = makeRoomAir();
  makeSnow(scene, air);
  makePanes(scene, air);
  const dots = makeDots(scene, air, o.small);
  const glows = makeGlows(scene, air);
  const her = makeHerAtHome(scene, herPaint(air));
  her.over.position.set(BED.x - 0.03, BED.y + 0.05, BED.z1 - 0.02);
  const eye = makeRoomEye(canvas, air, tap);

  // ---- the room, made again whenever something in it changed
  let journey = first;
  let mode = modeOf(first);
  let room: Mesh | null = null;
  let spots: Spot[] = [];
  let chest: string[] = [];
  let made = "";
  let built = 0;
  let corners = 0;
  function build() {
    const key = JSON.stringify([mode, journey.home.map((t) => [t.id, t.name, t.form, t.yours, t.by])]);
    if (key === made) return;
    made = key;
    const t0 = performance.now();
    const sheet = makeSheet();
    const b = new Build();
    const { out, chest: rest } = arrange(journey.home);
    buildRoom(b, sheet, { things: journey.home.length, asleep: mode === "asleep", out: mode === "out" });
    spots = buildThings(b, sheet, out);
    chest = rest.map((t) => t.id);
    const g = b.geometry();
    bake(renderer, g);
    const next = new Mesh(g, roomPaint(air, sheet.texture));
    next.frustumCulled = false;
    if (room) {
      scene.remove(room);
      letGo(room);
    }
    room = next;
    scene.add(next);
    glows.bulbs(journey.home.length >= LIGHTS);
    corners = b.count;
    built = Math.round(performance.now() - t0);
    hold(held);
  }

  // ---- her
  const pos = new Vector3();
  let at: StandName = "floor";
  let way: (readonly [number, number])[] = [];
  let walked = 0;
  let stayed = 0;
  let yaw = 0;
  let turn = 0;
  let nod = 0;
  let joy = 0;
  let said = "";
  /** She turns to what was pressed, for a while. */
  let glance = { to: 0, left: 0 };
  /** Where the page has her by now; the room follows once she has walked there. */
  let going: Mode | null = null;
  const say = (line: string) => {
    if (line !== said) o.onDoing(line);
    said = line;
  };
  const go = (to: StandName) => {
    const a: Stand = STANDS[at];
    const z: Stand = STANDS[to];
    way = [...[...(a.via ?? [])].reverse(), HUB, ...(z.via ?? []), z.p];
    at = to;
    say("在走來走去");
  };
  const put = (name: StandName) => {
    const s: Stand = STANDS[name];
    at = name;
    way = [];
    stayed = 0;
    pos.set(s.p[0], s.y, s.p[1]);
    yaw = s.face;
    say(s.say);
  };
  /** The room as `mode` has it, at once. */
  function settle(from: Mode | null) {
    going = null;
    build();
    her.group.visible = mode !== "out";
    her.over.visible = mode === "asleep";
    if (mode === "asleep") {
      pos.set(BED.x, 0.645, BED.z0 + 1.68);
      way = [];
      say("睡著了");
    } else if (mode === "out") say("她出門了");
    else if (from === "out") {
      put("door");
      go("stove");
    } else put(from === "asleep" ? "bed" : (DAY[Math.floor(Math.random() * 4)] ?? "floor"));
  }
  /** The canvas goes dark for a moment while the quilt or the coat changes place. */
  let dip = 0;
  function change(to: Mode) {
    if (to === mode) {
      going = null;
      return;
    }
    if (mode === "up" && going !== to) {
      going = to;
      go(to === "asleep" ? "bed" : "door");
    } else if (mode !== "up" && dip === 0) turnOver(to);
  }
  function turnOver(to: Mode) {
    going = null;
    canvas.style.opacity = "0";
    dip = window.setTimeout(() => {
      dip = 0;
      const from = mode;
      mode = to;
      light();
      settle(from);
      canvas.style.opacity = "";
      change(modeOf(journey));
    }, 260);
  }

  const v = new Vector3();
  function live(dt: number, clock: number) {
    joy = Math.max(0, joy - dt / 1.7);
    if (mode === "out") return;
    const here: Stand = STANDS[at];
    let pose: HomePose = here.pose;
    let turnTo = 0;
    let nodTo = 0;
    const next = way[0];
    if (mode === "asleep") {
      pose = "sleep";
      turnTo = 0.66 + (joy > 0 ? Math.sin(joy * Math.PI) * 0.25 : 0);
      nodTo = 0.42;
    } else if (next && joy === 0) {
      pose = "walk";
      const dx = next[0] - pos.x;
      const dz = next[1] - pos.z;
      const d = Math.hypot(dx, dz);
      const step = Math.min(d, dt * PACE);
      walked += step;
      if (d > 1e-3) {
        pos.x += (dx / d) * step;
        pos.z += (dz / d) * step;
        yaw += turned(yaw, Math.atan2(dx, dz)) * (1 - Math.exp(-dt * 7));
      }
      pos.y = lerp(pos.y, way.length === 1 && d < 0.3 ? here.y : 0, 1 - Math.exp(-dt * 12));
      if (d < 0.03) {
        way.shift();
        if (way.length === 0) {
          stayed = 0;
          say(here.say);
        }
      }
    } else if (next) pose = "stand";
    else {
      stayed += dt;
      pos.x = lerp(pos.x, here.p[0], 1 - Math.exp(-dt * 6));
      pos.z = lerp(pos.z, here.p[1], 1 - Math.exp(-dt * 6));
      pos.y = lerp(pos.y, here.y, 1 - Math.exp(-dt * 12));
      yaw += turned(yaw, joy > 0 && pose === "stand" ? eye.look.az : here.face) * (1 - Math.exp(-dt * 6));
      turnTo = here.gaze[Math.floor(stayed / 5) % here.gaze.length] ?? 0;
      if (glance.left > 0) {
        glance.left -= dt;
        turnTo = clamp(turned(yaw, glance.to), -1.1, 1.1);
      }
      if (stayed > (going ? Math.min(1.2, here.stay) : here.stay) && glance.left <= 0) {
        if (going) turnOver(going);
        else if (dip === 0) {
          const other = DAY.filter((k) => k !== at);
          go(other[Math.floor(Math.random() * other.length)] ?? "floor");
        }
      }
    }
    if (joy > 0 && mode === "up") {
      turnTo = clamp(turned(yaw, eye.look.az), -1.1, 1.1);
      nodTo = -0.16;
    }
    const k = 1 - Math.exp(-dt * 6);
    turn = lerp(turn, turnTo, k);
    nod = lerp(nod, nodTo, k);
    her.group.position.copy(pos);
    her.group.rotation.set(mode === "asleep" ? -Math.PI / 2 : 0, mode === "asleep" ? 0 : yaw, 0);
    her.live({ pose, walked, turn, nod, joy, dt, clock });
    her.group.updateMatrixWorld();
    // where she stands in the light
    her.head.getWorldPosition(v);
    const [top, low] = air.u.her.value;
    if (mode === "asleep") {
      top.set(0, -9, 0, 0.1);
      low.set(0, -9, 0, 0.1);
      air.u.feet.value.set(0, -9, 0);
    } else {
      top.set(v.x, v.y + 0.13, v.z, 0.17);
      low.set((v.x + pos.x) / 2, v.y - 0.42, (v.z + pos.z) / 2, 0.21);
      air.u.feet.value.set(pos.x, Math.max(0.01, pos.y), pos.z);
    }
  }

  // ---- pressing
  let held: string | null = null;
  let hop = 0;
  function hold(id: string | null) {
    const spot = spots.find((s) => s.thing.id === id);
    if (id !== held && spot) hop = 1;
    held = id;
    const u = (room?.material as ReturnType<typeof roomPaint> | undefined)?.uniforms;
    if (u?.pick) u.pick.value = spot?.id ?? 0;
    if (spot && mode === "up") glance = { to: Math.atan2((spot.lo[0] + spot.hi[0]) / 2 - pos.x, (spot.lo[2] + spot.hi[2]) / 2 - pos.z), left: 4 };
  }
  type Corners = Readonly<Record<"lo" | "hi", readonly [number, number, number]>>;
  const big: Corners = { lo: [CHEST.x - 0.26, 0, CHEST.z - 0.5], hi: [CHEST.x + 0.26, CHEST.y, CHEST.z + 0.5] };
  const boxOf = (id: string): Corners | null => {
    const spot = spots.find((s) => s.thing.id === id);
    return spot ?? (id === CHEST_MARK || chest.includes(id) ? big : null);
  };
  const ray = new Raycaster();
  const box = new Box3();
  /** What is under a place on the page: her, a present, the chest. */
  function under(x: number, y: number): string | null {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), eye.camera);
    let best: string | null = null;
    let far = Number.POSITIVE_INFINITY;
    if (mode !== "out") {
      her.head.getWorldPosition(v);
      v.y += mode === "asleep" ? 0 : 0.12;
      const reach = Math.max(0.2, 14 / (eye.scale(1) / v.distanceTo(eye.camera.position)));
      if (ray.ray.distanceToPoint(v) < reach) far = v.distanceTo(eye.camera.position) - 0.2;
      if (mode === "up") {
        v.y -= 0.5;
        if (ray.ray.distanceToPoint(v) < 0.26) far = Math.min(far, v.distanceTo(eye.camera.position) - 0.2);
      }
      if (far < 1e9) best = "";
    }
    const all: ({ id: string } & Corners)[] = [...spots.map((s) => ({ id: s.thing.id, lo: s.lo, hi: s.hi })), { id: CHEST_MARK, ...big }];
    for (const s of all) {
      box.min.set(...s.lo).addScalar(-0.012);
      box.max.set(...s.hi).addScalar(0.012);
      if (!ray.ray.intersectBox(box, v)) continue;
      const d = v.distanceTo(eye.camera.position);
      if (d < far) {
        far = d;
        best = s.id;
      }
    }
    return best;
  }
  function tap(x: number, y: number) {
    const what = under(x, y);
    if (what === "") joy = 1;
    o.onPick(what || null);
  }
  const point = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.buttons === 0) canvas.style.cursor = under(e.clientX, e.clientY) === null ? "" : "pointer";
  };
  canvas.addEventListener("pointermove", point);

  // ---- frames
  const light = () => air.at(taipeiHour(Date.now()), mode === "asleep", mode === "out");
  function size() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    eye.size(w, h);
    dots.value = glows.scale.value = eye.scale(ratio);
  }
  const middle = new Vector3();
  let frame = 0;
  let pending = 0;
  let last = 0;
  let clock = 3;
  let slow = 0;
  let count = 0;
  let lightAt = -1e9;
  let near = false;
  function draw(now: number) {
    pending = 0;
    if (document.hidden) return; // `visibilitychange` starts it again
    const real = Math.min(0.3, (now - last) / 1000 || 0.016);
    const dt = Math.min(0.05, real);
    last = now;
    frame += 1;
    clock += dt;
    air.u.time.value = clock;
    if (now - lightAt > 10_000) {
      lightAt = now;
      light();
    }
    air.burn(clock, mode === "asleep", mode === "out", false);
    hop = Math.max(0, hop - dt / 0.5);
    const u = (room?.material as ReturnType<typeof roomPaint> | undefined)?.uniforms;
    if (u?.hop) u.hop.value = Math.abs(Math.sin(hop * Math.PI * 1.5)) * hop;
    live(dt, clock);
    if (mode === "out") middle.set(0, 0.9, 0);
    else {
      her.head.getWorldPosition(middle);
      if (mode === "up") middle.y -= 0.22;
    }
    eye.see(dt, middle);
    renderer.render(scene, eye.camera);
    if (eye.look.zoom > 1.35 !== near) {
      near = !near;
      o.onNear(near);
    }
    // A slow machine gets fewer pixels, a step at a time.
    if (frame > 50 && real < 0.2) {
      slow += real;
      count += 1;
      if (count === 60) {
        if (slow / 60 > 0.022 && ratio > 1) {
          ratio = Math.max(1, ratio - 0.25);
          size();
        }
        slow = count = 0;
      }
    }
    wake();
  }
  const wake = () => {
    if (pending === 0 && !document.hidden) pending = requestAnimationFrame(draw);
  };
  const lost = (e: Event) => {
    e.preventDefault();
    o.onLost();
  };
  const sizes = new ResizeObserver(size);
  sizes.observe(canvas);
  document.addEventListener("visibilitychange", wake);
  canvas.addEventListener("webglcontextlost", lost);

  size();
  light();
  settle(null);
  wake();

  const scenes: RoomScene & { stage?: unknown } = {
    update(next) {
      journey = next;
      build();
      change(modeOf(next));
    },
    hold,
    placeOf(id) {
      const b = boxOf(id);
      if (!b) return null;
      const r = canvas.getBoundingClientRect();
      const [x, y] = [[1e9, -1e9], [1e9, -1e9]] as [[number, number], [number, number]];
      for (let i = 0; i < 8; i++) {
        v.set((i & 1 ? b.hi : b.lo)[0], (i & 2 ? b.hi : b.lo)[1], (i & 4 ? b.hi : b.lo)[2]).project(eye.camera);
        const px = r.left + ((v.x + 1) / 2) * r.width;
        const py = r.top + ((1 - v.y) / 2) * r.height;
        x[0] = Math.min(x[0], px);
        x[1] = Math.max(x[1], px);
        y[0] = Math.min(y[0], py);
        y[1] = Math.max(y[1], py);
      }
      return { x: x[0], y: y[0], width: x[1] - x[0], height: y[1] - y[0] };
    },
    stowed: () => chest,
    info: () => ({ frames: frame, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, corners, ratio, built }),
    dispose() {
      cancelAnimationFrame(pending);
      pending = -1;
      window.clearTimeout(dip);
      sizes.disconnect();
      document.removeEventListener("visibilitychange", wake);
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("pointermove", point);
      eye.dispose();
      letGo(scene);
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
  // for the pictures and the measuring: puts her somewhere, and turns the eye
  if (import.meta.env.DEV) scenes.stage = { put, go, eye: eye.want, joy: () => tapHer(), her: () => her.head.getWorldPosition(v).project(eye.camera).toArray(), stay: () => (stayed = -1e9) };
  function tapHer() {
    joy = 1;
  }
  return scenes;
}
