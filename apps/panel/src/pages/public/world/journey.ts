// What the journey says, in numbers and in words: where she is now, the lines about her, and where things go on
// the map. Nothing here is guessed: a thing she has not found is not in the data, so it is not in any of these.

import type { Journey } from "@miyoria/contracts/api";
import { WORLD } from "@/lib/world";

const HER = WORLD.pronoun;

/** How far north she is at `now`, in metres: `km` was right at `at`, and she walks on from there, never past `next_km`. */
export function metresAt(j: Journey, now: number): number {
  const at = j.km * 1000;
  const since = now - Date.parse(j.at);
  if (!j.walking || !(since > 0)) return at;
  const walked = (since / 3600) * j.km_per_hour;
  if (j.heading === "home") return Math.max(at - walked, Math.min(at, (j.next_km ?? 0) * 1000));
  return j.next_km === null ? at + walked : Math.min(at + walked, Math.max(at, j.next_km * 1000));
}

export const isOut = (j: Journey) => j.place !== "home" || j.walking;
const oneDecimal = (metres: number) => (Math.floor(metres / 100 + 1e-6) / 10).toFixed(1);

/** 「往北 12.4 公里」, or 「在家」. */
export function whereLine(j: Journey, now: number): string {
  return isOut(j) ? `往北 ${oneDecimal(metresAt(j, now))} 公里` : "在家";
}

/** What she does there, in a word or two. */
export function doingLine(j: Journey): string {
  if (!isOut(j)) return j.sleeping ? "睡著了" : j.today_km > 0 ? `今天走了 ${j.today_km.toFixed(1)} 公里` : "";
  if (j.sleeping) return "在雪洞裡睡著了";
  if (j.walking) return j.heading === "home" ? "在走回家" : "在走路";
  if (j.pause === "talking") return "停下來跟人說話";
  if (j.pause === "live") return "停在這裡直播";
  if (j.pause === "night") return "今天走到這裡";
  if (j.pause === "resting") return "坐著休息";
  if (j.heading === "home") return "在回家的路上";
  return "站在雪地裡";
}

/** The one line inside her house, where nothing is drawn or before she does anything. */
export function insideLine(j: Journey): string {
  if (isOut(j)) return `${HER}出門了`;
  return j.sleeping ? "睡著了" : `${HER}在家`;
}

/** The two as one line, for a link to the page. */
export function journeyLine(j: Journey, now: number): string {
  return [whereLine(j, now), doingLine(j)].filter(Boolean).join(",");
}

/** The one line under the distance: what she does, and what is in sight from there. */
export function stateLine(j: Journey, now: number): string {
  if (!isOut(j)) return doingLine(j);
  const m = metresAt(j, now);
  const left = j.forest_km - m / 1000;
  let view = "";
  if (j.place === "forest" || left <= 0) view = "四周都是樹";
  else if (m < 3300) view = "還看得到家";
  else if (left < 0.4) view = "樹就在前面";
  else view = `離樹線還有 ${left.toFixed(1)} 公里`;
  return `${doingLine(j)},${view}`;
}

/** What the map says under the distance. */
export function foundLine(j: Journey): string {
  if (j.finds.length === 0) return `${HER}還沒碰到什麼`;
  return j.unknown > 0 ? `碰到 ${j.finds.length} 樣東西,還有 ${j.unknown} 樣沒碰到` : `碰到 ${j.finds.length} 樣東西`;
}

/** `2026-12-22T…` or `2026-12-22` as 「12 月 22 日」, by the day in Taipei. */
export function dayLabel(at: string): string {
  const ms = Date.parse(at);
  if (Number.isNaN(ms)) return at;
  const d = new Date(at.length > 10 ? ms + 8 * 3_600_000 : ms);
  return `${d.getUTCMonth() + 1} 月 ${d.getUTCDate()} 日`;
}

/** When to ask again: before she can have got farther than the answer covers, and at least once a minute. */
export function askAgainIn(j: Journey | undefined, now: number): number {
  const MINUTE = 60_000;
  if (!j?.walking || j.next_km === null || j.km_per_hour <= 0) return MINUTE;
  const left = Math.abs(j.next_km * 1000 - metresAt(j, now));
  return Math.min(MINUTE, Math.max(10_000, (left / ((j.km_per_hour * 1000) / 3600)) * 1000));
}

// ---- the map ---------------------------------------------------------------------------------------------

/** How much of the map's height the open field takes; the forest has the rest. */
const FIELD = 0.84;
/** How deep into the forest the top of the map is, in kilometres. */
const DEEP = 6;

/** Where `km` is on the map, 0 at the house, 1 at the top. */
export function mapHeight(km: number, forestKm: number): number {
  if (km <= forestKm) return Math.max(0, (km / forestKm) * FIELD);
  return Math.min(1, FIELD + ((km - forestKm) / DEEP) * (1 - FIELD));
}

/** How far aside of the middle her line is there, about -1..1: a wander one can follow, not the one on the snow. */
export const mapAside = (km: number) => 0.6 * Math.sin(km * 0.13 + 0.5) + 0.3 * Math.sin(km * 0.34 + 2.2) - 0.2;

/** Pushes heights apart so no two labels touch: `ys` ascending, at least `gap` between, none over `max`. */
export function spread(ys: readonly number[], gap: number, max: number): number[] {
  const out = [...ys];
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i] ?? 0, (out[i - 1] ?? 0) + gap);
  for (let i = out.length - 1, top = max; i >= 0; i--, top -= gap) out[i] = Math.min(out[i] ?? 0, top);
  return out;
}
