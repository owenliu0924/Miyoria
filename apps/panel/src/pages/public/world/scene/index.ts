// The snowfield as a picture that moves: it is given where she is (`JourneyView`), and draws that. It decides
// nothing about her. The only module of the page that needs `three`; the page loads it on demand.

import {
  ColorManagement, DirectionalLight, LinearSRGBColorSpace, type Mesh, type Object3D, PCFShadowMap, Raycaster, Scene, Vector2, Vector3, WebGLRenderer,
} from "three";
import type { Journey } from "@miyoria/contracts/api";
import { metresAt } from "../journey";
import { makeAir } from "./air";
import { makeEye } from "./camera";
import { taipeiHour } from "./daylight";
import { makeDrifts } from "./drifts";
import { makeFlakes } from "./flakes";
import { makeForest, makeLumps, makeSaplings, type Saplings } from "./forest";
import { makeGround } from "./ground";
import { makeHouse } from "./house";
import { clamp, lerp, path, seeded, smooth, STEP } from "./math";
import { headTurn, hue, loadMiyo, makeMiyo, type Miyo, stepPhase } from "./miyo";
import { letGo } from "./release";
import { makeSky } from "./sky";
import { makeBurrow, makeThings } from "./things";

/** The mark of her house, beside the finds' own ids. */
export const HOUSE_MARK = "house";
/** Farther off than this, the page has her somewhere else: the scene is built again there. */
const JUMP = 150;
/** How tall she is, with the tuft on her head. */
const TALL = 1.55;
/** The first picture waits so long for her, no longer. */
const WAIT = 6000;
/** A mark is worth pressing within this many metres of the eye. */
const MARK_REACH = 420;
/** The house, and the forest, are only built when she may see them. */
const HOUSE_WITHIN = 5000;
const FOREST_WITHIN = 9000;

export interface SceneOptions {
  /** A narrow screen or a phone: fewer trees, smaller shadows, fewer pixels. */
  small: boolean;
  /** Where the marks are now, in CSS pixels of the canvas; `null` while a thing is out of view. */
  onMark: (id: string, at: { x: number; y: number } | null) => void;
  /** Something with a mark was pressed itself, not its mark. */
  onPick: (id: string) => void;
  /** The eye went all the way up, or came back down. */
  onMap: (on: boolean) => void;
  /** She is not where this scene was built, or the browser took the graphics away. */
  onStale: () => void;
  onLost: () => void;
}

export interface WorldScene {
  /** Settles once she stands in it, cannot be had, or takes too long: then the picture may be shown. */
  whole: Promise<void>;
  update(journey: Journey): void;
  setMap(on: boolean): void;
  /** A short look closer at her window, or back from there; `false` when there is no house to look at. */
  visit(on: boolean): boolean;
  /** Draws nothing while one is inside. */
  rest(on: boolean): void;
  /** Frames drawn and what the last one cost, for measuring. */
  info(): { frames: number; calls: number; triangles: number; ratio: number };
  dispose(): void;
}

/** Whether she is indoors: at home, and not about to be anywhere else. */
const isHome = (j: Journey) => j.place === "home" && !j.walking;

/** How far north her footprints reach, in metres from the house. */
function farthest(j: Journey, m: number): number {
  if (isHome(j)) return (j.today_km * 1000) / 2;
  return j.heading === "home" ? Math.max(m, (j.today_km * 1000 + m) / 2) : m;
}

/** Throws where there is no WebGL. */
export function mountScene(canvas: HTMLCanvasElement, first: Journey, o: SceneOptions): WorldScene {
  ColorManagement.enabled = false; // colours are written as they should look
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = LinearSRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  let ratio = Math.min(window.devicePixelRatio || 1, o.small ? 1.5 : 2);

  let journey = first;
  const from = metresAt(first, Date.now()); // the scene starts where she is, so numbers stay small
  const forest = first.forest_km * 1000;
  const edge = from - forest;
  const rnd = seeded(11);

  const scene = new Scene();
  const air = makeAir();
  const drifts = makeDrifts(from);
  const ground = makeGround(scene, air, drifts, from, edge, o.small);
  const sky = makeSky(scene, air, drifts, rnd);
  /** Where she is, whether or not her figure is there yet. */
  const at = new Vector3();
  let yaw = Math.PI;
  let her: Miyo | null = null;
  let gave = false;
  let saplings: Saplings | null = null;
  const trees = () => (saplings ??= makeSaplings(air, drifts, o.small, rnd));
  const house = from < HOUSE_WITHIN ? makeHouse(scene, air, drifts, ground, from) : null;
  const burrow = makeBurrow(scene, air, drifts, ground);
  const things = makeThings(scene, air, drifts, ground, trees, from);
  const flakes = makeFlakes(scene, air, o.small, rnd);
  const woods = edge > -FOREST_WITHIN ? makeForest(scene, air, drifts, trees(), from, edge, o.small, rnd) : null;
  const lumps = woods ? makeLumps(scene, air, drifts, flakes.scale, rnd) : null;
  const eye = makeEye(canvas, air, drifts, from, isHome(first) ? 0.27 : first.sleeping ? 0.15 : 0.36, o.onMap, pick);

  const lamp = new DirectionalLight("#fff", 1);
  lamp.castShadow = true;
  lamp.shadow.mapSize.setScalar(o.small ? 1024 : 2048);
  Object.assign(lamp.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 140 });
  lamp.shadow.radius = 4;
  lamp.shadow.bias = -0.0012;
  scene.add(lamp, lamp.target);

  const door = house ? new Vector3(house.group.position.x, 0, house.group.position.z - 1.8) : null;
  if (door) door.y = drifts.height(door.x, door.z) + 1.9;
  const subject = { at: new Vector3(), m: from, home: false };

  // ---- walking
  let gone = 0;
  let clock = 0;
  let glance = 0;
  let nextGlance = 26;
  function walk(dt: number) {
    const dir = journey.heading === "home" ? -1 : 1;
    // `ahead`: what she still has to walk to be where the program has her. A little more or less is made up in
    // her pace, never by a slide.
    const ahead = (metresAt(journey, Date.now()) - (from + gone)) * dir;
    if (Math.abs(ahead) > JUMP) o.onStale();
    const moving = !journey.sleeping && (ahead > STEP || (journey.walking && ahead > -20));
    if (glance > 0) glance = Math.max(0, glance - dt / 5.5);
    else if (moving) {
      gone += dir * dt * (journey.km_per_hour / 3.6) * clamp(1 + ahead / 40, 0.55, 1.6);
      nextGlance -= dt;
      if (nextGlance < 0) {
        glance = 1;
        nextGlance = 35 + rnd() * 50;
      }
    }
    if (!moving || glance > 0) gone += clamp((Math.floor(gone / STEP) + 0.5) * STEP - gone, -dt * 0.4, dt * 0.4); // both feet down
    const m = from + gone;
    const z = -gone;
    const x = path(m);
    at.set(x, drifts.height(x, z) - 0.03, z);
    yaw = (dir > 0 ? Math.PI : 0) - (path(m + 0.5) - path(m - 0.5)) * dir;
    if (her?.group.visible) figure(her, moving, dir, dt);
    ground.own.her.value.copy(at);
    ground.own.north.value = from - farthest(journey, m);
    return m;
  }

  let looked = 0;
  /** Her figure there: walking, sitting in the snow, or standing and looking round to the eye. */
  function figure(she: Miyo, moving: boolean, dir: number, dt: number) {
    const turning = Math.sin(Math.PI * glance);
    const sits = !moving && journey.pause === "resting";
    const to = Math.atan2(eye.camera.position.x - at.x, eye.camera.position.z - at.z);
    looked = lerp(looked, moving || sits ? headTurn(yaw, to) * turning : 0, 1 - Math.exp(-dt * 7));
    she.group.position.copy(at);
    // she turns a little herself when what she looks at is behind her
    she.group.rotation.y = yaw + headTurn(yaw, to, 0.8) * turning * 0.7;
    const clip = moving && glance === 0 ? "walk" : sits ? "sit_floor" : glance > 0 ? "idle" : clock % 24 < 6 ? "look_around" : clock % 24 > 18 ? "look_up" : "idle";
    const face = glance > 0.2 ? "happy" : sits || clock % 40 > 26 ? "calm" : "happy";
    she.live({ clip, face, dt, phase: stepPhase((dir * gone) / STEP, dir > 0), turn: looked });
    // the light of the hour, with nearly all of its colour taken out: her white is white and her skin is skin
    const { sunc, amb, sun, wood } = air.u;
    const l = she.light;
    const much = lerp(0.88, 1, smooth(0.5, 0.95, sunc.value.y)) * (1 - wood.value * 0.08);
    hue(sunc.value, 0.22, l.bright.value).multiplyScalar(much);
    hue(amb.value, 0.45, l.dim.value).multiplyScalar(much * lerp(0.88, 0.8, air.u.night.value));
    hue(amb.value, 1, l.ink.value).multiplyScalar(0.13);
    l.key.value.copy(eye.camera.position).sub(at).normalize().multiplyScalar(0.55).add(sun.value).setY(sun.value.y + 0.55).normalize();
  }

  function show() {
    const home = isHome(journey);
    if (her) her.group.visible = !home && !journey.sleeping;
    house?.show(journey.home.length, home, journey.sleeping);
    burrow.show(journey.sleeping && !home, at.x, at.z);
    if (things.sync(journey.finds)) woods?.clear();
  }

  // ---- marks
  const v = new Vector3();
  const seen = new Set<string>();
  /** `up`: how many pixels over the place the mark stands. */
  function mark(id: string, at: Vector3, reach: number, up = 0) {
    v.copy(at).project(eye.camera);
    const on = air.u.paper.value < 0.05 && v.z < 1 && Math.abs(v.x) < 0.98 && Math.abs(v.y) < 0.96 && at.distanceTo(eye.camera.position) < reach;
    if (on) o.onMark(id, { x: ((v.x + 1) / 2) * canvas.clientWidth, y: ((1 - v.y) / 2) * canvas.clientHeight - up });
    else if (seen.has(id)) o.onMark(id, null);
    if (on) seen.add(id);
    else seen.delete(id);
  }
  const roof = new Vector3();

  const ray = new Raycaster();
  /** A tap at `x`, `y` (-1..1 across the canvas). */
  function pick(x: number, y: number) {
    if (air.u.paper.value > 0.05) return;
    ray.setFromCamera(new Vector2(x, y), eye.camera);
    const hit = (g: Object3D) => g.visible && ray.intersectObject(g).some((i) => (i.object as Partial<Mesh>).isMesh);
    if (house && hit(house.group)) o.onPick(HOUSE_MARK);
    else for (const [id, t] of things.placed) if (seen.has(id) && hit(t.group)) return o.onPick(id);
  }

  // ---- frames
  function size() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    eye.size(w, h);
    sky.ratio(ratio);
    flakes.scale.value = eye.scale(ratio);
    house?.size(flakes.scale.value, ratio);
  }

  let frame = 0;
  let last = 0;
  let pending = 0;
  let slow = 0;
  let count = 0;
  let lightAt = -1e9;
  let resting = false;
  const sill = new Vector3();
  function draw(now: number) {
    pending = 0;
    if (document.hidden || resting) return; // `visibilitychange` or `rest` starts it again
    const real = Math.min(0.3, (now - last) / 1000 || 0.016);
    const dt = Math.min(0.06, real);
    last = now;
    frame += 1;
    clock += dt;
    air.u.time.value = clock + 30;
    if (now - lightAt > 10_000) {
      lightAt = now;
      air.at(taipeiHour(Date.now()));
    }
    const m = walk(dt);
    const home = isHome(journey);
    eye.ease(dt);
    air.u.wood.value = smooth(forest - 25, forest + 55, m) * (1 - air.u.paper.value);
    subject.m = m;
    subject.home = home && door !== null;
    subject.at.copy(subject.home && door ? door : at);
    if (!subject.home) subject.at.y += journey.sleeping ? 0.5 : TALL * 0.55;
    eye.stand(subject);
    if (house) eye.visit(sill.set(-0.9, 1.3, -3.6).multiplyScalar(house.group.scale.y).add(house.group.position), house.group.scale.y);

    woods?.plant(at, things.gaps);
    lumps?.frame(at, things.placed.has("loud-snow") && Math.abs((things.placed.get("loud-snow")?.at.z ?? 1e9) - at.z) < 40);
    house?.frame(home ? 0 : at.distanceTo(house.group.position));
    things.frame();
    sky.frame(eye.camera, m, forest);
    lamp.target.position.copy(subject.at);
    lamp.position.copy(subject.at).addScaledVector(air.u.sun.value, 60);
    flakes.mid.value.copy(at).lerp(eye.camera.position, 0.55).setY(at.y);
    flakes.points.visible = eye.look.far < 0.62;
    ground.blow(eye.look.far < 0.7 && air.u.wood.value < 0.95);
    renderer.render(scene, eye.camera);

    for (const t of things.placed.values()) mark(t.id, t.at, MARK_REACH);
    if (house) mark(HOUSE_MARK, roof.copy(house.group.position).setY(house.group.position.y + 5.7 * house.group.scale.y), 4000, 16);

    // A slow machine gets less, a step at a time.
    if (frame > 50 && real < 0.2) {
      slow += real;
      count += 1;
      if (count === 60) {
        if (slow / 60 > 0.022) lighter();
        slow = count = 0;
      }
    }
    wake();
  }
  /** Fewer pixels, then she without her outline, then no cast shadows. */
  let spared = 0;
  function lighter() {
    if (ratio > 1) {
      ratio = Math.max(1, ratio - 0.25);
      size();
      return;
    }
    spared += 1;
    if (spared === 1) her?.plain(true);
    if (spared === 2) lamp.castShadow = false;
  }
  const wake = () => {
    if (pending === 0 && !document.hidden && !resting) pending = requestAnimationFrame(draw);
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
  walk(0);
  show();
  wake();

  const whole = Promise.race([
    loadMiyo().then(
      (gltf) => {
        const she = makeMiyo(gltf, air, "coat", TALL, 1);
        if (gave) return she.dispose();
        her = she;
        she.plain(spared > 0);
        scene.add(she.group);
        show();
      },
      (e: unknown) => console.warn("her figure did not come; the snow is there without her", e),
    ),
    new Promise<void>((done) => setTimeout(done, WAIT)),
  ]);

  return {
    whole,
    update(next) {
      journey = next;
      show();
    },
    setMap: eye.map,
    visit(on) {
      const seen = house?.group.visible === true && air.u.paper.value < 0.05;
      eye.closer(on && seen);
      return seen;
    },
    rest(on) {
      resting = on;
      wake();
    },
    info: () => ({ frames: frame, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, ratio }),
    dispose() {
      cancelAnimationFrame(pending);
      pending = -1;
      sizes.disconnect();
      document.removeEventListener("visibilitychange", wake);
      canvas.removeEventListener("webglcontextlost", lost);
      eye.dispose();
      gave = true;
      her?.dispose();
      letGo(scene);
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
