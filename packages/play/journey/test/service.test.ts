// The journey over its real tables: what she decides, says and posts and when not, what people give
// her and what of it stays, and what a line of hers may hold.

import type { ExecContext } from "@miyoria/gate/actions";
import { openTestDb, type TestDb } from "@miyoria/store/testing";
import { type ContextKey, type PersonId, PlatformSinksKey } from "@miyoria/types";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type Choice,
  type Found,
  JourneyConfigSchema,
  JourneyPrompt,
  JourneyService,
  JourneyStore,
  type JourneyWriter,
  journeySchema,
  postCapability,
  worldProblems,
} from "../src/index.js";
import type { PostRow } from "../src/store.js";
import { type Busy, DAY_MS, dayStart } from "../src/walk.js";
import { findOf, THINGS } from "../src/world.js";

const CONFIG = JourneyConfigSchema.parse({ channel: "discord:1:2" });
const HOUR = 3_600_000;
const MINUTE = 60_000;
const T0 = dayStart(Date.UTC(2026, 11, 22, 8), CONFIG);
const signal = new AbortController().signal;
const ANN = "p-ann" as PersonId;
const BEN = "p-ben" as PersonId;

let t: TestDb;
let store: JourneyStore;
let journey: JourneyService;
let now: number;
let busy: Busy | null;
let choice: { choice: Choice; km: number | null } | null;
let words: boolean;
let writes: boolean;
let held: boolean;
let posted: PostRow[];
let found: Found[];
let asked: { facts: readonly string[]; may?: readonly Choice[] }[];

const writer: JourneyWriter = {
  async decide({ facts, may }) {
    asked.push({ facts, may });
    if (choice === null) throw new Error("no model");
    return choice;
  },
  async atFind({ facts, find }) {
    asked.push({ facts });
    if (!words) throw new Error("no words");
    return `碰到${find.title}了。`;
  },
  async goodNight({ facts, km }) {
    asked.push({ facts });
    if (!words) throw new Error("no words");
    return `走了 ${km} 公里,晚安。`;
  },
  async presents() {
    return ["桌燈"];
  },
};

function open(config = CONFIG) {
  return new JourneyService(store, {
    config,
    clock: { now: () => now } as never,
    log: { info: () => {}, warn: () => {} },
    busy: () => busy,
    writer: () => (writes ? writer : null),
    post: async (post) => {
      if (held) return "held";
      const taken = store.settle(post.id, "sent");
      if (taken !== null) posted.push(taken);
      return "sent";
    },
    onFind: (f) => void found.push(f),
  });
}

beforeEach(() => {
  t = openTestDb({ identity: true, plugins: [journeySchema] });
  store = new JourneyStore(t.db);
  now = T0;
  busy = null;
  choice = { choice: "stay", km: null };
  words = true;
  writes = true;
  held = false;
  posted = [];
  found = [];
  asked = [];
  journey = open();
});
afterEach(() => t.close());

/** Minutes pass, with a restart now and then. */
async function pass(ms: number, step = 5 * MINUTE) {
  for (const until = now + ms; now < until; ) {
    now += step;
    journey.sync();
    await journey.think(signal);
    if (now % (45 * MINUTE) === 0) journey = open();
  }
}

describe("whether she goes", () => {
  it("is hers, once a day", async () => {
    choice = { choice: "walk", km: 2 };
    await pass(23 * HOUR);
    expect(asked.filter((a) => a.may !== undefined)).toHaveLength(1);
    expect(asked[0]?.may).toEqual(["stay", "walk", "north"]);
    expect(store.walk()?.walk).toMatchObject({ kind: null, trip: 2 });
    expect(store.diary(5)[0]?.text).toContain("走了 4 公里");
  });

  it("is a short walk every third day when no model answers", async () => {
    choice = null;
    await pass(6 * DAY_MS, 10 * MINUTE);
    expect(store.walk()?.walk.trip).toBe(3);
  });

  it("waits for the api, and for her to be free", async () => {
    choice = { choice: "north", km: null };
    writes = false;
    await pass(6 * HOUR);
    expect(asked).toEqual([]);
    writes = true;
    busy = "live";
    await pass(HOUR);
    expect(asked).toEqual([]);
    busy = null;
    await pass(HOUR);
    expect(store.walk()?.walk.kind).toBe("north");
  });

  it("is hers in a conversation too, but not at night, nor twice", () => {
    now = T0 + 13 * HOUR;
    expect(journey.go("north")).toContain("太晚");
    now = T0 + DAY_MS;
    expect(journey.go("home")).toBe("你在家裡");
    expect(journey.go("north")).toBeNull();
    expect(journey.go("walk", 2)).toBe("你已經在外面了");
    now += HOUR;
    expect(journey.go("home")).toBeNull();
    expect(journey.view()).toMatchObject({ heading: "home", walking: true });
    expect(journey.go("home")).toBe("你已經在回家的路上了");
  });
});

describe("what she says", () => {
  it("is at most a find and a good night a day, and the forest once, over a whole way north", async () => {
    choice = { choice: "on", km: null };
    journey.go("north");
    await pass(7 * DAY_MS);
    const days = new Map<string, string[]>();
    for (const p of posted) days.set(p.day, [...(days.get(p.day) ?? []), p.kind]);
    for (const kinds of days.values()) {
      expect(new Set(kinds).size).toBe(kinds.length);
      expect(kinds.filter((k) => k !== "forest").length).toBeLessThanOrEqual(2);
    }
    expect(posted.filter((p) => p.kind === "forest")).toHaveLength(1);
    expect(found).toHaveLength(12);
    expect(new Set(found.map((f) => f.id)).size).toBe(12);
  });

  it("knows nothing of what she has not found", async () => {
    journey.go("north");
    await pass(3 * HOUR);
    const told = `${asked.map((a) => a.facts.join("\n")).join("\n")}\n${journey.facts().join("\n")}`;
    expect(told).toContain("木桿");
    for (const word of ["森林", "裂縫", "手套", "椅子", "腳印", "空地", "沒找到"]) {
      expect(told).not.toContain(word);
    }
  });

  it("waits while she is busy, and is not said the day after", async () => {
    held = true;
    journey.go("north");
    await pass(2 * HOUR);
    busy = "talking";
    held = false;
    expect(store.waiting()).toHaveLength(1);
    await pass(HOUR);
    expect(posted).toEqual([]);
    await pass(DAY_MS);
    busy = null;
    await pass(MINUTE * 10);
    expect(posted.map((p) => p.kind)).not.toContain("find");
    expect(store.waiting()).toEqual([]);
  });

  it("goes nowhere without a channel", async () => {
    journey = open({ ...CONFIG, channel: "" });
    journey.go("north");
    for (let i = 0; i < 200; i++) {
      now += 5 * MINUTE;
      await journey.think(signal);
    }
    expect(posted).toEqual([]);
    expect(store.waiting()).toEqual([]);
    expect(store.diary(5)).toHaveLength(1);
  });

  it("is a plain good night without words, and nothing at the find", async () => {
    words = false;
    journey.go("walk", 4.5);
    await pass(14 * HOUR);
    expect(posted.map((p) => p.text)).toEqual(["今天走了 9 公里,碰到一根木桿。晚安。"]);
    expect(found).toMatchObject([{ id: "pole", said: null }]);
  });

  it("goes to the channel once, unprompted", async () => {
    const where: ContextKey = { platform: "discord", scope: "1", channel: "2", kind: "channel" };
    journey.go("north");
    held = true;
    await pass(2 * HOUR);
    const sent: unknown[] = [];
    const sinks = { get: () => ({ send: async (...a: unknown[]) => void sent.push(a) }) };
    const services = { get: (k: unknown) => (k === PlatformSinksKey ? sinks : undefined) };
    const ctx = { services, signal } as unknown as ExecContext;
    const say = postCapability(store, where);
    const post = store.waiting()[0]?.id;
    await say.execute({ post }, ctx);
    await expect(say.execute({ post }, ctx)).rejects.toThrow("already");
    expect(sent).toEqual([
      [where, { text: "碰到一根木桿了。", reply_to: null, proactive: true }, signal],
    ]);
  });
});

describe("what people give her", () => {
  it("goes along once per person and trip, and stays in her house", async () => {
    expect(journey.offer(ANN).can).toBe(true);
    expect(journey.give(ANN, "umbrella")).toEqual({ ok: true });
    expect(journey.give(ANN, "socks")).toMatchObject({ reason: "given" });
    expect(journey.give(BEN, "umbrella")).toMatchObject({ reason: "taken" });
    expect(journey.give(BEN, "rocket")).toMatchObject({ reason: "unknown" });
    expect(journey.offer(BEN).things).toHaveLength(THINGS.length - 1);
    expect(journey.view()).toMatchObject({ carrying: [{ id: "umbrella", person: ANN }], home: [] });
    journey.go("walk", 1);
    now += 2 * HOUR;
    expect(journey.view()).toMatchObject({ carrying: [], home: [{ name: "折疊傘", person: ANN }] });
    expect(journey.offer(ANN).can).toBe(true);
    expect(journey.facts().join()).toContain("你家裡有大家送的:折疊傘");
    const prompt = new JourneyPrompt(journey, writer.presents, () => now);
    expect((await prompt.contribute())[0]?.body).toContain("折疊傘、桌燈");
  });

  it("is not taken on the way home from the north", () => {
    journey.go("north");
    now = T0 + 9 * HOUR;
    journey.go("home");
    expect(journey.give(ANN, "umbrella")).toMatchObject({ reason: "coming_home" });
    expect(journey.offer(ANN)).toMatchObject({ can: false });
  });

  it("stays when its giver is forgotten, and follows a merge", () => {
    journey.give(ANN, "umbrella");
    now += MINUTE;
    journey.give(BEN, "spoon");
    expect(store.merge(ANN, BEN)).toEqual({ journey_gift: 0 });
    expect(store.gifts(1)).toMatchObject([
      { thing: "umbrella", person: ANN },
      { thing: "spoon", person: null },
    ]);
    expect(store.merge(BEN, ANN)).toEqual({ journey_gift: 1 });
    expect(store.forget([BEN])).toEqual({ journey_gift: 1 });
    expect(store.gifts(1).map((g) => g.person)).toEqual([null, null]);
  });
});

describe("a line of hers", () => {
  const pole = findOf("pole");
  const allowed = { found: pole === null ? [] : [pole], distances: [4, 23.4] };

  it("holds the distances of the state only", () => {
    expect(worldProblems("走了 23 公里,腳好酸", allowed)).toEqual([]);
    expect(worldProblems("走了二十三公里", allowed)).toEqual([]);
    expect(worldProblems("走了 40km", allowed)).toHaveLength(1);
    expect(worldProblems("再兩公里就到", allowed)).toHaveLength(1);
  });

  it("holds nothing she made up or has not found, and is not told what it was", () => {
    expect(worldProblems("木桿上的紅漆都褪色了", allowed)).toEqual([]);
    const ahead = worldProblems("前面好像有一片森林", allowed);
    expect(ahead).toHaveLength(1);
    expect(ahead).toEqual(worldProblems("路邊有一間旅館", allowed));
  });
});
