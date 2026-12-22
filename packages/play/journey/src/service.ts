// `JourneyService` (`JourneyKey`): the one journey there is. `sync` carries her to now (`walk.ts`) and
// notes what she is busy with; `think` has her decide and speak, one thing a call, and works off what
// she has to say in the channel. Both only follow what is stored, so either may stop at any time.

import { createHash } from "node:crypto";
import { errorMessage, type Logger } from "@miyoria/runtime/kernel";
import { type Clock, type PersonId, type Timestamp, toTimestamp } from "@miyoria/types";
import { worldProblems } from "./check.js";
import type { JourneyConfig } from "./config.js";
import { type JourneyStore, type PostRow, thingsLeft } from "./store.js";
import {
  advance,
  awake,
  type Busy,
  DAY_MS,
  dayOf,
  dayStart,
  MAX_WALK_KM,
  type Position,
  position,
  setOut,
  turnBack,
  type Walk,
} from "./walk.js";
import {
  END_KM,
  FINDS,
  type Find,
  FOREST_ID,
  FOREST_KM,
  findOf,
  THINGS,
  thingName,
} from "./world.js";
import type { Choice, JourneyWriter } from "./writer.js";

const HOUR_MS = 3_600_000;
/** Tries to have her say something at a find, and the time between two. */
const FIND_TRIES = 3;
const FIND_AGAIN_MS = 10 * 60_000;
/** A post the gate held is tried again after this. */
const POST_AGAIN_MS = 10 * 60_000;
const DEFAULT_WALK_KM = 3;
const DIARY_LINES = 5;

/** What she found, as everybody may see it. */
export interface Found {
  id: string;
  km: number;
  title: string;
  look: string;
  at: Timestamp;
  said: string | null;
}

export interface JourneyView extends Omit<Position, "at"> {
  at: Timestamp;
  km_per_hour: number;
  forest_km: number;
  today_km: number;
  finds: Found[];
  unknown: number;
  diary: { day: string; text: string }[];
  carrying: { id: string; name: string; person: PersonId | null }[];
  home: { id: string; name: string; at: Timestamp; person: PersonId | null }[];
}

export type GiftRefusal = "coming_home" | "given" | "taken" | "unknown";

const WHY: Record<GiftRefusal, string> = {
  coming_home: "她在回家的路上,等她下次出門再給",
  given: "這一趟你已經給過了",
  taken: "這個她已經帶著了,換一個",
  unknown: "沒有這個東西",
};

export interface JourneyServiceOptions {
  config: JourneyConfig;
  clock: Clock;
  log: Pick<Logger, "info" | "warn">;
  /** What holds her now; `undefined`: nobody can tell, so what was known goes on. */
  busy: () => Busy | null | undefined;
  /** Looked up at each use: the api may restart. */
  writer: () => JourneyWriter | null;
  /**
   * Says a post through the gate. `held`: not now (a pause, a rule), `sent`: it went out or is
   * lost for good.
   */
  post: (post: PostRow, signal: AbortSignal) => Promise<"sent" | "held">;
  /** She found something and said her word there. */
  onFind: (found: Found) => void;
}

export class JourneyService {
  /** When a find she had no words for is tried again. */
  #findAt = 0;
  /** When a held post is tried again. */
  #postAt = 0;

  constructor(
    private readonly store: JourneyStore,
    private readonly o: JourneyServiceOptions,
  ) {}

  // ---- where she is ---------------------------------------------------------------------------

  /** Carries her to now. */
  sync(): Walk {
    const { clock, config } = this.o;
    const now = clock.now();
    const from = this.store.walk()?.walk ?? this.store.begin(now);
    const done = advance(from, this.#found(), now, config);
    // What held her until now is counted with what was known; from now on with what is.
    const known = this.o.busy();
    const busy = known === undefined ? done.walk.busy : known;
    done.walk.busy = busy;
    if (from.kind !== null || busy !== from.busy) this.store.advanced(done, config);
    for (const e of done.ended) this.o.log.info({ trip: e.trip }, "journey: she is home");
    return done.walk;
  }

  #found(): Set<string> {
    return new Set(this.store.finds().map((f) => f.id));
  }

  /** What she found, by distance. */
  finds(): Found[] {
    return this.store
      .finds()
      .flatMap((f) => {
        const find = findOf(f.id);
        if (find === null) return [];
        const { id, km, title, look } = find;
        return [{ id, km, title, look, at: f.at, said: f.said }];
      })
      .sort((a, b) => a.km - b.km);
  }

  view(): JourneyView {
    const { config } = this.o;
    const walk = this.sync();
    const finds = this.finds();
    const at = position(walk, new Set(finds.map((f) => f.id)), config, FOREST_KM);
    const today = this.store.day(dayOf(walk.at, config))?.km ?? 0;
    return {
      ...at,
      at: toTimestamp(at.at),
      km_per_hour: config.km_per_hour,
      forest_km: FOREST_KM,
      today_km: Math.round(today * 10) / 10,
      finds,
      unknown: FINDS.length - finds.length,
      diary: this.store.diary(DIARY_LINES),
      carrying: this.store
        .gifts(walk.trip)
        .map((g) => ({ id: g.thing, name: thingName(g.thing), person: g.person })),
      home: this.store.home().map((g) => ({
        id: g.id,
        name: thingName(g.thing),
        at: g.home_at ?? g.given_at,
        person: g.person,
      })),
    };
  }

  // ---- gifts ----------------------------------------------------------------------------------

  /** What `person` could give her now, or why nothing. */
  offer(person: PersonId): {
    can: boolean;
    why: string | null;
    things: { id: string; name: string }[];
  } {
    const walk = this.sync();
    const gifts = this.store.gifts(walk.trip);
    const things = thingsLeft(gifts).map(({ id, name }) => ({ id, name }));
    const no = (why: string) => ({ can: false, why, things });
    if (walk.home_at !== null) return no(WHY.coming_home);
    if (gifts.some((g) => g.person === person)) return no(WHY.given);
    if (things.length === 0) return no("她已經帶滿了");
    return { can: true, why: null, things };
  }

  give(
    person: PersonId,
    thing: string,
  ): { ok: true } | { ok: false; reason: GiftRefusal; message: string } {
    const no = (reason: GiftRefusal) => ({ ok: false as const, reason, message: WHY[reason] });
    if (!THINGS.some((t) => t.id === thing)) return no("unknown");
    const walk = this.sync();
    if (walk.home_at !== null) return no("coming_home");
    const gifts = this.store.gifts(walk.trip);
    if (gifts.some((g) => g.person === person)) return no("given");
    if (!this.store.give(walk.trip, person, thing, this.o.clock.now())) return no("taken");
    return { ok: true };
  }

  // ---- going and turning back -----------------------------------------------------------------

  /** She goes, or turns back, by her own word; `null`: done, else why not. */
  go(where: "walk" | "north" | "home", km: number | null = null): string | null {
    const { clock, config, log } = this.o;
    const walk = this.sync();
    let next: Walk | null;
    if (where === "home") {
      next = turnBack(walk);
      if (next === null) return walk.kind === null ? "你在家裡" : "你已經在回家的路上了";
    } else {
      if (walk.kind === null && !awake(clock.now(), config)) return "現在太晚了,天亮再走";
      next = setOut(walk, where, km ?? DEFAULT_WALK_KM);
      if (next === null) return "你已經在外面了";
    }
    this.store.save(next);
    this.store.decided(dayOf(next.at, config));
    log.info({ where, km: walk.km }, "journey: she goes");
    return null;
  }

  // ---- what she knows -------------------------------------------------------------------------

  /** What is so, as lines for her; only what is stored. `presents`: what else is in her house. */
  facts(presents: readonly string[] = []): string[] {
    const v = this.view();
    const lines = [whereLine(v)];
    if (v.today_km > 0) lines.push(`今天走了 ${kmText(v.today_km)}。`);
    if (v.finds.length > 0) {
      const list = v.finds.map(
        (f) => `- ${f.km} 公里:${f.look}${f.said === null ? "" : `(你那時:${f.said})`}`,
      );
      lines.push(`你在路上碰過的(離家往北多遠):\n${list.join("\n")}`);
    }
    if (v.carrying.length > 0) {
      lines.push(`朋友給你帶上路的:${v.carrying.map((c) => c.name).join("、")}。`);
    }
    const house = [...new Set([...v.home.map((h) => h.name), ...presents])].slice(0, 20);
    if (house.length > 0) lines.push(`你家裡有大家送的:${house.join("、")}。`);
    if (v.diary.length > 0) {
      lines.push(`你的日記:\n${v.diary.map((d) => `- ${d.day} ${d.text}`).join("\n")}`);
    }
    return lines;
  }

  #told(extra: { find?: Find; km?: number } = {}) {
    const v = this.view();
    const found = v.finds.flatMap((f) => findOf(f.id) ?? []);
    const distances = [
      v.km,
      v.today_km,
      ...found.map((f) => f.km),
      ...(extra.km === undefined ? [] : [extra.km]),
    ];
    return {
      facts: this.facts(),
      problems: (text: string) => worldProblems(text, { found, distances }),
    };
  }

  // ---- her side -------------------------------------------------------------------------------

  /** One thing she has to say, decide or post. Nothing until the api is up: her words come from it. */
  async think(signal: AbortSignal): Promise<void> {
    if (this.o.writer() === null) return;
    if (await this.#sayFind(signal)) return;
    if (await this.#sayGoodNight(signal)) return;
    if (await this.#decide(signal)) return;
    await this.#post(signal);
  }

  get #posts(): boolean {
    return this.o.config.channel !== "";
  }

  async #sayFind(signal: AbortSignal): Promise<boolean> {
    const { clock, config, log } = this.o;
    this.sync();
    if (clock.now() < this.#findAt) return false;
    const row = this.store.finds().find((f) => f.said === null && f.tries < FIND_TRIES);
    const find = row === undefined ? null : findOf(row.id);
    if (row === undefined || find === null) return false;
    try {
      const writer = this.#writer();
      const said = await writer.atFind({ ...this.#told(), find, signal });
      const kind = find.id === FOREST_ID ? ("forest" as const) : ("find" as const);
      // A find of a day that is over is not news any more; the forest is.
      const news = kind === "forest" || row.day === dayOf(clock.now(), config);
      const post = this.#posts && news ? { day: row.day, kind } : null;
      this.store.said(find.id, said, post, clock.now());
    } catch (error) {
      if (signal.aborted) return true;
      log.warn({ find: find.id, err: errorMessage(error) }, "journey: she found no words for it");
      this.store.saidNothing(find.id);
      this.#findAt = clock.now() + FIND_AGAIN_MS;
      if (row.tries + 1 < FIND_TRIES) return true;
    }
    const found = this.finds().find((f) => f.id === find.id);
    if (found !== undefined) this.o.onFind(found);
    return true;
  }

  /** The line of a day she walked, once she is in bed; a day that is over without one gets it too. */
  async #sayGoodNight(signal: AbortSignal): Promise<boolean> {
    const { clock, config, log } = this.o;
    const walk = this.sync();
    const today = dayOf(clock.now(), config);
    const inBed = !awake(clock.now(), config) && walk.kind !== "walk" && walk.busy === null;
    const row = this.store.unwritten().find((d) => d.day < today || inBed);
    if (row === undefined) return false;
    const finds = this.store
      .finds()
      .flatMap((f) => (f.day === row.day ? (findOf(f.id) ?? []) : []));
    const km = Math.round(row.km * 10) / 10;
    let text: string;
    try {
      text = await this.#writer().goodNight({ ...this.#told({ km }), km, finds, signal });
    } catch (error) {
      if (signal.aborted) return true;
      log.warn({ day: row.day, err: errorMessage(error) }, "journey: a plain good night");
      text = plainNight(km, finds);
    }
    this.store.wrote(
      row.day,
      text,
      this.#posts && row.day === dayOf(clock.now(), config),
      clock.now(),
    );
    return true;
  }

  /** Once a day of hers: whether to go out, or on the road whether to go on. */
  async #decide(signal: AbortSignal): Promise<boolean> {
    const { clock, config, log } = this.o;
    const walk = this.sync();
    const now = clock.now();
    const today = dayOf(now, config);
    if (this.store.walk()?.decided === today) return false;
    if (walk.busy !== null || !awake(now, config)) return false;
    const home = walk.kind === null;
    if (!home && (walk.kind !== "north" || walk.home_at !== null)) return false;
    if (home && now < dayStart(now, config) + leaveAfter(today)) return false;
    const atEnd = walk.km >= END_KM;
    const may: Choice[] = home
      ? ["stay", "walk", "north"]
      : atEnd
        ? ["stay", "home"]
        : ["on", "home"];
    let made: { choice: Choice; km: number | null };
    try {
      made = await this.#writer().decide({ facts: this.#told().facts, may, signal });
      if (!may.includes(made.choice)) throw new Error(`not a choice: ${made.choice}`);
    } catch (error) {
      if (signal.aborted) return true;
      log.warn({ err: errorMessage(error) }, "journey: the default decides");
      made = { choice: home ? this.#usual(now) : atEnd ? "home" : "on", km: null };
    }
    log.info(made, "journey: she decided");
    this.store.decided(today);
    // She may have gone by her own word in a conversation meanwhile, or home.
    const since = this.sync();
    if ((since.kind === null) !== home || since.trip !== walk.trip) return true;
    const { choice, km } = made;
    if (choice === "walk" || choice === "north" || choice === "home") this.go(choice, km);
    return true;
  }

  /** Without her word: a short walk when she was not out for two days. */
  #usual(now: number): Choice {
    const { config } = this.o;
    const out = [1, 2].some((n) => (this.store.day(dayOf(now - n * DAY_MS, config))?.km ?? 0) > 0);
    return out ? "stay" : "walk";
  }

  async #post(signal: AbortSignal): Promise<void> {
    const { clock, config } = this.o;
    const now = clock.now();
    const today = dayOf(now, config);
    for (const post of this.store.waiting()) {
      // Yesterday's news is not said today, so a day never has more than its own two.
      if (!this.#posts || (post.kind !== "forest" && post.day !== today)) {
        this.store.settle(post.id, "dropped");
        continue;
      }
      if (this.sync().busy !== null || now < this.#postAt) return;
      if ((await this.o.post(post, signal)) === "held") this.#postAt = now + POST_AGAIN_MS;
      return;
    }
  }

  #writer(): JourneyWriter {
    const writer = this.o.writer();
    if (writer === null) throw new Error("nobody writes for her");
    return writer;
  }
}

const kmText = (km: number): string => `${Number.isInteger(km) ? km : km.toFixed(1)} 公里`;

/** Where she is and what she is at, in a line. */
export function whereLine(v: JourneyView): string {
  const far = v.km < 1 ? "離家不到 1 公里" : `離家北邊約 ${Math.floor(v.km)} 公里`;
  // From farther than a short walk she is home a day later (`turnBack`).
  if (v.heading === "home" && v.km > MAX_WALK_KM) return "你在回家的路上,過一天就到家。";
  if (v.place === "home") {
    return v.heading === null ? "你在自己的小木屋裡。" : "你正要出門,人還在小木屋門口。";
  }
  const where = v.place === "forest" ? `你在森林裡,${far}` : `你在雪地上,${far}`;
  if (v.sleeping) return `${where},挖了雪洞睡在這裡。`;
  if (v.pause === "resting") return `${where},停下來休息。`;
  const way = v.heading === "home" ? "往家的方向" : "往北";
  return v.walking ? `${where},正${way}走。` : `${where},先停著,等一下再${way}走。`;
}

/** The good night of a day she had no words for. */
export function plainNight(km: number, finds: readonly Find[]): string {
  const saw = finds.length === 0 ? "都是雪" : `碰到${finds.map((f) => f.title).join("、")}`;
  return `今天走了 ${kmText(km)},${saw}。晚安。`;
}

/** How long after she got up she thinks of going out: another hour each day, the same all day. */
function leaveAfter(day: string): number {
  return HOUR_MS * (0.5 + (createHash("sha256").update(day).digest().readUInt16BE(0) / 65_536) * 4);
}
