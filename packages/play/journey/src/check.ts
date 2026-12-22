// What a line of hers about the snowfield may hold, checked by the program: no distance the state does
// not have, nothing that is there but was not found, no place or company she made up. The names of
// people are the api's to check. What is wrong is said without naming it: she must not learn from a
// correction what lies ahead.

import type { Find } from "./world.js";
import { FINDS } from "./world.js";

const DIGITS = "零一二三四五六七八九";
const DISTANCE =
  /(\d+(?:\.\d+)?|[零一二兩三四五六七八九十]+)\s*(?:多|幾)?\s*(?:公里|km|k(?![a-z]))/gi;

/** `二十三` as 23; up to 99. */
function chinese(text: string): number {
  const t = text.replaceAll("兩", "二");
  if (!t.includes("十")) return Number([...t].map((c) => DIGITS.indexOf(c)).join(""));
  const [tens = "", ones = ""] = t.split("十");
  return (tens === "" ? 1 : DIGITS.indexOf(tens)) * 10 + (ones === "" ? 0 : DIGITS.indexOf(ones));
}

const PLACES =
  /商店|便利|餐廳|旅館|湖|島|橋|塔|山(?!藥)|洞穴|遺跡|(?<!沒)(?:遇到|碰到|看到|見到)[^,,。!!??沒]{0,5}(?:有人|個人|陌生人|動物|兔子|狐狸|熊|狗|貓)/;

export interface Allowed {
  /** What she has found, this one too. */
  found: readonly Find[];
  /** Every distance of the state, in kilometres. */
  distances: readonly number[];
  /** What she has with her or at home, as it is told to her. */
  things: readonly string[];
}

/** What is wrong with `text`, for her to write it again; empty: nothing. */
export function worldProblems(text: string, { found, distances, things }: Allowed): string[] {
  const out: string[] = [];
  // People name what they give her, and she may call it that.
  const rest = things.reduce((t, name) => t.replaceAll(name, " "), text);
  for (const [, said = ""] of rest.matchAll(DISTANCE)) {
    const km = /^\d/.test(said) ? Number(said) : chinese(said);
    if (!distances.some((d) => Math.abs(d - km) < 1)) {
      out.push("距離只能用材料裡寫的");
      break;
    }
  }
  const seen = found.flatMap((f) => [f.title, f.look, ...f.words]).join("\n");
  const ids = new Set(found.map((f) => f.id));
  const ahead = FINDS.filter((f) => !ids.has(f.id)).flatMap((f) => f.words);
  if (PLACES.test(rest) || ahead.some((w) => rest.includes(w) && !seen.includes(w))) {
    out.push("只能寫材料裡有的東西和地方,不要多出別的");
  }
  return out;
}
