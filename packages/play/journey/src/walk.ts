// Where she is, as pure functions of the stored walk and the time: nothing here reads a clock or
// keeps anything. `advance` carries a walk to `now` in one step or in a thousand with the same
// result, so a restart or a missed hour puts her where she would have been.
//
// - She walks while she is up (`wake_hour` to `sleep_hour`), not busy and not resting at a find.
// - A short walk (`walk`) turns back at `until_km`, or earlier so that she is home by bedtime; held up
//   on the way, she still walks home, late. She never sleeps outside on one.
// - On a way north (`north`) she sleeps where she is and goes on in the morning, until the known world
//   ends or she turns back. Going home from there is not walked: a day later she is home.
// - `busy` is what held since `at`: the caller advances first and sets the new one after.

import { END_KM, FINDS } from "./world.js";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;
/** As far as a short walk goes. */
export const MAX_WALK_KM = 6;

export type Busy = "talking" | "live";

export interface Walk {
  /** Epoch ms: `km` was right then. */
  at: number;
  km: number;
  /** The trip she is on, or at home the next one. */
  trip: number;
  kind: "walk" | "north" | null;
  heading: "north" | "home" | null;
  /** Where a short walk turns back. */
  until_km: number | null;
  busy: Busy | null;
  /** She stays at a find until then. */
  rest_until: number | null;
  /** On the way home from the north: when she is there. */
  home_at: number | null;
}

export interface WalkRules {
  km_per_hour: number;
  wake_hour: number;
  sleep_hour: number;
  rest_minutes: number;
  utc_offset_minutes: number;
}

export interface Advanced {
  walk: Walk;
  /** Kilometres walked, by her day. */
  walked: Map<string, number>;
  /** What she found, in order. */
  finds: { id: string; at: number }[];
  /** Trips that ended at home. */
  ended: { trip: number; at: number }[];
}

export function atHome(at: number, trip: number, busy: Busy | null = null): Walk {
  return {
    at,
    km: 0,
    trip,
    kind: null,
    heading: null,
    until_km: null,
    busy,
    rest_until: null,
    home_at: null,
  };
}

/** Her day of `at` (`2026-12-22`): it turns when she gets up. */
export function dayOf(at: number, r: WalkRules): string {
  const local = at + r.utc_offset_minutes * MINUTE_MS - r.wake_hour * HOUR_MS;
  return new Date(local).toISOString().slice(0, 10);
}

/** When she got up on her day of `at`. */
export function dayStart(at: number, r: WalkRules): number {
  const shift = r.utc_offset_minutes * MINUTE_MS - r.wake_hour * HOUR_MS;
  return Math.floor((at + shift) / DAY_MS) * DAY_MS - shift;
}

/** When she goes to bed on her day of `at`; the end of the day when she never does. */
function bedtime(at: number, r: WalkRules): number {
  const hours = (r.sleep_hour - r.wake_hour + 24) % 24;
  return dayStart(at, r) + (hours === 0 ? 24 : hours) * HOUR_MS;
}

export function awake(at: number, r: WalkRules): boolean {
  return at < bedtime(at, r);
}

function nextEdge(at: number, r: WalkRules): number {
  const bed = bedtime(at, r);
  return at < bed ? bed : dayStart(at, r) + DAY_MS;
}

/** The first thing past `km` she has not found. */
function nextFind(km: number, found: ReadonlySet<string>) {
  return FINDS.find((f) => f.km > km && !found.has(f.id)) ?? null;
}

/** Whether she walks at `w.at`, as far as the hours, what she is at and a rest go. */
function free(w: Walk, r: WalkRules): boolean {
  return (
    w.heading !== null &&
    w.home_at === null &&
    w.busy === null &&
    (w.rest_until === null || w.rest_until <= w.at) &&
    (w.kind === "walk" || awake(w.at, r))
  );
}

/** How far north a short walk may go from here to be home by bedtime, at most its goal. */
function turnKm(w: Walk, r: WalkRules, perMs: number): number {
  const left = awake(w.at, r) ? bedtime(w.at, r) - w.at : 0;
  return Math.min(w.until_km ?? 0, (w.km + perMs * left) / 2);
}

export function advance(
  from: Walk,
  already: ReadonlySet<string>,
  now: number,
  r: WalkRules,
): Advanced {
  let w = { ...from };
  const found = new Set(already);
  const out: Omit<Advanced, "walk"> = { walked: new Map(), finds: [], ended: [] };
  const perMs = r.km_per_hour / HOUR_MS;
  const arrive = (at: number) => {
    out.ended.push({ trip: w.trip, at });
    w = atHome(at, w.trip + 1, w.busy);
  };
  while (w.at < now) {
    if (w.rest_until !== null && w.rest_until <= w.at) w.rest_until = null;
    if (w.home_at !== null) {
      if (w.home_at > now) w.at = now;
      else arrive(w.home_at);
      continue;
    }
    const edge = Math.min(now, nextEdge(w.at, r));
    if (!free(w, r)) {
      w.at = w.rest_until === null ? edge : Math.min(edge, w.rest_until);
      continue;
    }
    let goal = 0;
    if (w.heading === "north") {
      goal = w.kind === "walk" ? turnKm(w, r, perMs) : END_KM;
      if (goal - w.km < 1e-9) {
        w.heading = w.kind === "walk" ? "home" : null;
        continue;
      }
    }
    const find = w.heading === "north" ? nextFind(w.km, found) : null;
    const stop = find !== null && find.km <= goal ? find.km : goal;
    const reach = w.at + Math.ceil(Math.abs(stop - w.km) / perMs);
    const day = dayOf(w.at, r);
    const before = w.km;
    if (reach <= edge) {
      w.km = stop;
      w.at = reach;
    } else {
      const step = perMs * (edge - w.at);
      w.km = w.heading === "north" ? Math.min(stop, w.km + step) : Math.max(stop, w.km - step);
      w.at = edge;
    }
    out.walked.set(day, (out.walked.get(day) ?? 0) + Math.abs(w.km - before));
    if (w.km !== stop) continue;
    if (w.heading === "home") {
      arrive(w.at);
    } else if (find !== null && find.km === stop) {
      found.add(find.id);
      out.finds.push({ id: find.id, at: w.at });
      w.rest_until = w.at + r.rest_minutes * MINUTE_MS;
    }
  }
  if (w.rest_until !== null && w.rest_until <= w.at) w.rest_until = null;
  return { walk: w, ...out };
}

/** She leaves the house: for a short walk of `km` out, or north. `null`: she is not at home. */
export function setOut(w: Walk, kind: "walk" | "north", km = 3): Walk | null {
  if (w.kind !== null) return null;
  const until_km = kind === "walk" ? Math.min(MAX_WALK_KM, Math.max(0.5, km)) : null;
  return { ...w, kind, heading: "north", until_km };
}

/** She turns back: near the house she walks, from farther away she is home a day later. */
export function turnBack(w: Walk): Walk | null {
  if (w.kind === null || w.heading === "home") return null;
  const back: Walk = { ...w, heading: "home", rest_until: null };
  return w.km <= MAX_WALK_KM
    ? { ...back, kind: "walk", until_km: w.km }
    : { ...back, home_at: w.at + DAY_MS };
}

/** The most the page may add up by itself before it asks again. */
const AHEAD_MS = 10 * MINUTE_MS;

export interface Position {
  place: "home" | "field" | "forest";
  km: number;
  walking: boolean;
  heading: "north" | "home" | null;
  next_km: number | null;
  at: number;
  sleeping: boolean;
  pause: "talking" | "live" | "night" | "resting" | null;
}

/** `w` as it is told: one decimal, and the time at which exactly that was right. */
export function position(
  w: Walk,
  found: ReadonlySet<string>,
  r: WalkRules,
  forestKm: number,
): Position {
  const walking = free(w, r) && !(w.kind === "north" && w.km >= END_KM);
  const up = awake(w.at, r);
  const sleeping = !up && !walking && w.busy === null;
  const north = w.heading === "north";
  // Rounded to where she has been, so that adding up from there never passes her.
  const tenth = north || !walking ? Math.floor(w.km * 10 + 1e-6) : Math.ceil(w.km * 10 - 1e-6);
  const km = tenth / 10;
  const perMs = r.km_per_hour / HOUR_MS;
  const at = walking ? w.at - Math.round(Math.abs(w.km - km) / perMs) : w.at;
  let next: number | null = null;
  if (walking) {
    const step = perMs * Math.min(AHEAD_MS, nextEdge(w.at, r) - w.at);
    const goal = !north ? 0 : w.kind === "walk" ? turnKm(w, r, perMs) : END_KM;
    // Where the next thing is only counts once she is about to be there.
    const find = north ? (nextFind(w.km, found)?.km ?? goal) : goal;
    next = north ? Math.min(w.km + step, goal, find) : Math.max(0, w.km - step);
    next = Math.round(Math.max(north ? w.km : 0, next) * 100) / 100;
  }
  let pause: Position["pause"] = null;
  if (!walking && w.home_at === null) {
    if (w.busy !== null) pause = w.busy;
    else if (!up) pause = "night";
    else if (w.kind !== null) pause = "resting";
  }
  return {
    place: w.km <= 0 ? "home" : w.km >= forestKm ? "forest" : "field",
    km,
    walking,
    heading: w.heading,
    next_km: next,
    at,
    sleeping,
    pause,
  };
}
