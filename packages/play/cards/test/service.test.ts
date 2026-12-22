// The relationship cards through the store's tables: a milestone and a keepsake are given once, the
// dex with series titles and their events, and forgetting and merging a person.

import { identitySchema, migrate } from "@miyoria/store";
import { openTestDb, type TestDb } from "@miyoria/store/testing";
import type { PersonId } from "@miyoria/types";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type CardOccasion,
  CardService,
  type CardServiceOptions,
  CardStore,
  cardsConfig,
  cardsSchema,
  drawRules,
  type IssueInput,
  type Part,
  SEED_PARTS,
  seededRandom,
} from "../src/index.js";

/** 2026-11-17 10:00 in her time zone (UTC+8). */
const T0 = Date.UTC(2026, 10, 17, 2, 0, 0);
const DAY = 86_400_000;
const FACE = {
  name: "小明",
  avatar_url: null,
  call_name: null,
  line: "今天也來了呢",
  stamp: null,
  fields: [],
  number: 1,
};
const FACE_NO_LINE = { ...FACE, line: null };
const FRIEND = {
  tier: "朋友",
  tier_label: "朋友 I",
  closeness: "不錯",
  trust: "有點信任",
  familiarity: "見過幾次",
  public_feeling: null,
};

let t: TestDb;
let store: CardStore;
let now: number;
let serials: number;

beforeEach(() => {
  now = T0;
  serials = 0;
  t = openTestDb({ identity: true, plugins: [cardsSchema], clock: { now: () => now } });
  store = new CardStore(t.db, t.events);
});

afterEach(() => t.close());

function service(overrides: Partial<CardServiceOptions> = {}): CardService {
  return new CardService(store, {
    config: cardsConfig(),
    clock: { now: () => now },
    random: seededRandom(1),
    newSerial: () => `MYR-TEST-0000-${String(++serials).padStart(4, "0")}`,
    ...overrides,
  });
}

/** One card straight through the store: `random` always 0 gives an N card, the first parts. */
function issue(person: PersonId, overrides: Partial<IssueInput> = {}) {
  return store.issue({
    person,
    kind: "milestone",
    serial: `MYR-DRAW-0000-${String(++serials).padStart(4, "0")}`,
    key: `test:${serials}`,
    face: FACE,
    relationship: FRIEND,
    rules: drawRules(cardsConfig()),
    random: () => 0,
    now,
    ...overrides,
  });
}

function events(type: string) {
  return t.events.query({ types: [type], order: "asc", limit: 1000 }).map((e) => e.envelope);
}

describe("the catalogue", () => {
  it("is seeded with every part of SEED_PARTS, as they are", () => {
    const byId = (a: Part, b: Part) => (a.id < b.id ? -1 : 1);
    expect([...store.catalogue()].sort(byId)).toEqual([...SEED_PARTS].sort(byId));
  });
});

describe("a milestone card", () => {
  const friends = { min: 15, label: "朋友" } as const;
  const occasion = (faces: number[]) => async () => {
    faces.push(1);
    return { face: FACE, relationship: FRIEND };
  };

  it("is free and once per tier", async () => {
    const cards = service();
    const asked: number[] = [];
    const first = await cards.issueMilestone("p1", friends, occasion(asked));
    if (!first.ok) throw new Error("refused");
    expect(first.issued.again).toBe(false);
    expect(first.issued.card).toMatchObject({
      kind: "milestone",
      price: 0,
      issue_key: "milestone:15",
      pity_hit: false,
    });
    // Asked again (down and up again, or a restart): the same card, her words not asked for.
    const again = await service().issueMilestone("p1", friends, occasion(asked));
    expect(again.ok && again.issued).toMatchObject({ again: true, card: first.issued.card });
    expect(asked).toHaveLength(1);
    expect(store.cards("p1").filter((c) => c.kind === "milestone")).toHaveLength(1);
    // Another tier is another card.
    expect(
      (await cards.issueMilestone("p1", { min: 45, label: "好朋友" }, occasion(asked))).ok,
    ).toBe(true);
    expect(events("cards.drawn").at(-1)?.data).toMatchObject({ kind: "milestone", price: 0 });
  });

  it("is never given twice for a tier, not after they asked her to forget them", async () => {
    const cards = service();
    const asked: number[] = [];
    expect((await cards.issueMilestone("p1", friends, occasion(asked))).ok).toBe(true);
    expect(store.milestoneGiven("p1", 15)).toBe(true);
    expect(store.forgetPerson(["p1"])).toMatchObject({ cards_card: 1 });
    expect(store.cards("p1")).toEqual([]);
    // The heart forgot the floor, the bond climbed back: no second card, her words not asked for.
    expect(await cards.issueMilestone("p1", friends, occasion(asked))).toEqual({
      ok: false,
      reason: "not_eligible",
    });
    expect(asked).toHaveLength(1);
    // A tier never reached still gives its card.
    expect(
      (await cards.issueMilestone("p1", { min: 45, label: "好朋友" }, occasion(asked))).ok,
    ).toBe(true);
  });

  it("merged, is the kept person's: no tier either had gives another", async () => {
    const cards = service();
    expect((await cards.issueMilestone("a", friends, occasion([]))).ok).toBe(true);
    store.merge("k", "a");
    expect(store.milestoneGiven("k", 15)).toBe(true);
    expect(store.milestoneGiven("a", 15)).toBe(false);
    store.forgetPerson(["k"]);
    expect(await cards.issueMilestone("k", friends, occasion([]))).toEqual({
      ok: false,
      reason: "not_eligible",
    });
  });

  it("is marked for every milestone card already there when the mark comes (migration 8)", () => {
    const before = { ...cardsSchema, migrations: cardsSchema.migrations.slice(0, 7) };
    const old = openTestDb({ identity: true, plugins: [before], clock: { now: () => now } });
    try {
      const card = (serial: string, person: string, kind: string, key: string | null, at: number) =>
        old.db.run(
          "INSERT INTO cards_card (serial, person_id, kind, rarity, parts, created_at, issue_key) VALUES ($serial, $person, $kind, 'N', '{}', $at, $key)",
          { serial, person, kind, key, at },
        );
      card("MYR-OLD-0000-0001", "p1", "milestone", "milestone:15", 10);
      card("MYR-OLD-0000-0002", "p1", "milestone", "milestone:45", 20);
      // A merge's leftover: a milestone card that is no longer the one of its key.
      card("MYR-OLD-0000-0003", "p2", "milestone", null, 30);
      card("MYR-OLD-0000-0004", "p2", "daily", "daily:x", 40);
      migrate(old.db, [identitySchema, cardsSchema]);
      expect(
        old.db.all("SELECT person_id, tier_min, given_at FROM cards_milestone ORDER BY tier_min"),
      ).toEqual([
        { person_id: "p1", tier_min: 15, given_at: 10 },
        { person_id: "p1", tier_min: 45, given_at: 20 },
      ]);
    } finally {
      old.close();
    }
  });

  it("is only for a tier above 認識 on the ladder, and not without a face", async () => {
    const cards = service();
    const asked: number[] = [];
    for (const tier of [
      { min: 0, label: "認識" },
      { min: 16, label: "朋友" },
      { min: 15, label: "好朋友" },
    ] as const) {
      expect(await cards.issueMilestone("p1", tier, occasion(asked))).toEqual({
        ok: false,
        reason: "not_eligible",
      });
    }
    expect(await cards.issueMilestone("p1", friends, async () => null)).toEqual({
      ok: false,
      reason: "no_face",
    });
    expect(asked).toEqual([]);
    expect(store.cards("p1")).toEqual([]);
  });
});

describe("a keepsake card", () => {
  const LEGACY = { first_seen: "2025-03-01T00:00:00.000Z", old_tier: "摯友", cards: 4 };
  const migrated = (p: PersonId) => store.importedLegacy(p) !== null;
  const words = async () => ({ face: FACE, relationship: FRIEND });

  it("is for someone the import brought, once, free", async () => {
    t.db.run(
      "INSERT INTO persons (id, name, handle, created_at, legacy) VALUES ('p9', '小九', '小九', 1, $legacy)",
      { legacy: JSON.stringify(LEGACY) },
    );
    expect(store.importedLegacy("p9")).toEqual(LEGACY);
    expect(store.importedLegacy("p1")).toBeNull();
    const cards = service({ migrated });
    expect(await cards.keepsake("p1", words)).toEqual({ ok: false, reason: "not_eligible" });
    // Nobody is from before without being told who.
    expect(await service().keepsake("p9", words)).toEqual({ ok: false, reason: "not_eligible" });
    const first = await cards.keepsake("p9", words);
    if (!first.ok) throw new Error("refused");
    expect(first.issued.card).toMatchObject({ kind: "keepsake", price: 0, issue_key: "keepsake" });
    const again = await cards.keepsake("p9", async () => {
      throw new Error("not asked again");
    });
    expect(again.ok && again.issued.again).toBe(true);
    expect(store.cards("p9")).toHaveLength(1);
  });

  it("is never given twice, not after they asked her to forget them", async () => {
    const cards = service({ migrated: () => true });
    const first = await cards.keepsake("p9", words);
    expect(first.ok).toBe(true);
    expect(store.keepsakeGiven("p9")).toBe(true);
    // Their cards go; the mark that they had their keepsake stays.
    expect(store.forgetPerson(["p9"])).toMatchObject({ cards_card: 1 });
    expect(store.cards("p9")).toEqual([]);
    expect(await cards.keepsake("p9", words)).toEqual({ ok: false, reason: "not_eligible" });
    expect(store.cards("p9")).toEqual([]);
  });

  it("merged, is the kept person's: neither gets another", async () => {
    const cards = service({ migrated: () => true });
    expect((await cards.keepsake("a", words)).ok).toBe(true);
    store.merge("k", "a");
    expect(store.keepsakeGiven("k")).toBe(true);
    expect(store.keepsakeGiven("a")).toBe(false);
    store.forgetPerson(["k"]);
    expect(await cards.keepsake("k", words)).toEqual({ ok: false, reason: "not_eligible" });
  });

  it("gets her line later, once, through the writer, and is let be after a few tries", async () => {
    const cards = service({ migrated: () => true });
    const fields = [{ label: "第一次見面", text: "2025-03-01" }];
    for (const p of ["p1", "p2", "p3"]) {
      const given = await cards.keepsake(p, async () => ({
        face: { ...FACE, line: null, fields },
        relationship: FRIEND,
      }));
      expect(given.ok).toBe(true);
    }
    const asked: { person: string; occasion: unknown }[] = [];
    const rewritten: string[] = [];
    const lines: Record<string, string | null> = { p1: "好久不見,還記得那年冬天嗎", p2: null };
    const faces = {
      async face(person: PersonId, occasion: CardOccasion) {
        asked.push({ person, occasion });
        // p3: someone she will not say anything about now.
        if (person === "p3") return null;
        return { face: { ...FACE, line: lines[person] ?? null }, relationship: FRIEND };
      },
      rewritten: (serial: string) => rewritten.push(serial),
    };
    const p1 = store.cards("p1")[0];
    store.setArtifact(p1?.serial ?? "", "art-1");
    expect(await cards.writeKeepsakeLines(faces, 10)).toEqual({ written: 1, tried: 3 });
    expect(asked[0]).toEqual({ person: "p1", occasion: { kind: "keepsake", facts: fields } });
    // Her line, and only it: the facts and the rest stay as issued; its picture of record goes.
    const written = store.card(p1?.serial ?? "");
    expect(written?.face).toMatchObject({
      line: "好久不見,還記得那年冬天嗎",
      fields,
      name: "小明",
    });
    expect(written?.artifact_id).toBeNull();
    expect(rewritten).toEqual([p1?.serial]);
    // Again: p1 is done; the others are tried until the third try, then let be.
    expect(await cards.writeKeepsakeLines(faces, 10)).toEqual({ written: 0, tried: 2 });
    expect(await cards.writeKeepsakeLines(faces, 10)).toEqual({ written: 0, tried: 2 });
    expect(await cards.writeKeepsakeLines(faces, 10)).toEqual({ written: 0, tried: 0 });
    expect(asked.filter((a) => a.person === "p1")).toHaveLength(1);
    expect(store.keepsakesWithoutLine(10)).toEqual([]);
    // A line is never written over.
    expect(store.setKeepsakeLine(p1?.serial ?? "", "另一句")).toBe(false);
    expect(store.card(p1?.serial ?? "")?.face.line).toBe("好久不見,還記得那年冬天嗎");
  });

  it("takes a few lines a pass, oldest first", async () => {
    const cards = service({ migrated: () => true });
    for (const p of ["p1", "p2", "p3"]) {
      now += 1000;
      await cards.keepsake(p, async () => ({ face: FACE_NO_LINE, relationship: FRIEND }));
    }
    const asked: string[] = [];
    const faces = {
      async face(person: PersonId) {
        asked.push(person);
        return { face: { ...FACE, line: `給 ${person}` }, relationship: FRIEND };
      },
    };
    expect(await cards.writeKeepsakeLines(faces, 2)).toEqual({ written: 2, tried: 2 });
    expect(asked).toEqual(["p1", "p2"]);
    expect(await cards.writeKeepsakeLines(faces, 2)).toEqual({ written: 1, tried: 1 });
    expect(asked).toEqual(["p1", "p2", "p3"]);
  });

  it("is marked for every keepsake card already there when the mark comes (migration 5)", () => {
    const before = { ...cardsSchema, migrations: cardsSchema.migrations.slice(0, 4) };
    const old = openTestDb({ identity: true, plugins: [before], clock: { now: () => now } });
    try {
      const card = (serial: string, person: string, kind: string, key: string | null, at: number) =>
        old.db.run(
          "INSERT INTO cards_card (serial, person_id, kind, rarity, parts, created_at, issue_key) VALUES ($serial, $person, $kind, 'N', '{}', $at, $key)",
          { serial, person, kind, key, at },
        );
      card("MYR-OLD-0000-0001", "p1", "keepsake", "keepsake", 10);
      card("MYR-OLD-0000-0002", "p2", "daily", null, 20);
      card("MYR-OLD-0000-0003", "p3", "keepsake", null, 30);
      card("MYR-OLD-0000-0004", "p3", "keepsake", "keepsake", 40);
      migrate(old.db, [identitySchema, cardsSchema]);
      const migrated = new CardStore(old.db, old.events);
      expect(migrated.keepsakeGiven("p1")).toBe(true);
      expect(migrated.keepsakeGiven("p2")).toBe(false);
      expect(migrated.keepsakeGiven("p3")).toBe(true);
      expect(
        old.db.all("SELECT person_id, given_at FROM cards_keepsake ORDER BY person_id"),
      ).toEqual([
        { person_id: "p1", given_at: 10 },
        { person_id: "p3", given_at: 30 },
      ]);
    } finally {
      old.close();
    }
  });
});

describe("the dex", () => {
  it("collects parts, not blanks, and counts repeats", () => {
    const first = issue("p1");
    const second = issue("p1");
    const collected = first.card.parts.filter((p) => !p.blank).map((p) => p.id);
    expect(first.new_parts).toEqual(collected);
    expect(second.new_parts).toEqual([]);
    const dex = service().dex("p1");
    expect(dex.parts.map((p) => [p.part, p.count]).sort()).toEqual(
      collected.map((id) => [id, 2]).sort(),
    );
    expect(dex.parts.every((p) => p.first_card === first.card.serial)).toBe(true);
    expect(dex.parts.some((p) => p.part.endsWith(".none"))).toBe(false);
  });

  it("gives a series' title once, on the card that completes it", () => {
    // The 眼鏡系列 is the plain glasses and the monocle; they already have the monocle.
    t.db.run(
      "INSERT INTO cards_dex (person_id, part_id, first_at, count) VALUES ('p1', 'accessory.monocle', 1, 1)",
    );
    const issued = issue("p1");
    expect(issued.card.parts.map((p) => p.id)).toContain("accessory.glasses");
    expect(issued.titles).toMatchObject([{ series: "glasses", title: "眼鏡控", public: false }]);
    expect(issue("p1").titles).toEqual([]);
    const dex = service().dex("p1");
    expect(dex.titles).toHaveLength(1);
    expect(dex.series.find((s) => s.id === "glasses")).toMatchObject({
      owned: 2,
      total: 2,
      complete: true,
    });
    expect(events("cards.titled").map((e) => e.data)).toEqual([
      { person: "p1", series: "glasses", title: "眼鏡控", serial: issued.card.serial },
    ]);
  });

  it("keeps a title theirs alone until they make it public, and back", () => {
    t.db.run(
      "INSERT INTO cards_dex (person_id, part_id, first_at, count) VALUES ('p1', 'accessory.monocle', 1, 1)",
    );
    issue("p1");
    const cards = service();
    expect(cards.publicTitles("p1")).toEqual([]);
    expect(cards.setTitlePublic("p1", "glasses", true)).toMatchObject({
      series: "glasses",
      title: "眼鏡控",
      public: true,
    });
    expect(cards.publicTitles("p1").map((x) => x.title)).toEqual(["眼鏡控"]);
    expect(cards.setTitlePublic("p1", "glasses", false)?.public).toBe(false);
    expect(cards.publicTitles("p1")).toEqual([]);
    // Nobody's title but their own, and only one they have.
    expect(cards.setTitlePublic("p2", "glasses", true)).toBeNull();
    expect(cards.setTitlePublic("p1", "sky", true)).toBeNull();
  });
});

describe("a person", () => {
  it("forgotten loses every row of theirs, nobody else's", () => {
    issue("p1");
    issue("p2");
    t.db.run("INSERT INTO cards_pity (person_id, since, updated_at) VALUES ('p1', 3, 1)");
    t.db.run("INSERT INTO cards_wishlist VALUES ('p1', 'pose.sway', 1, 1)");
    const counts = store.forgetPerson(["p1"]);
    expect(counts).toMatchObject({ cards_card: 1, cards_pity: 1, cards_wishlist: 1 });
    expect(store.cards("p1")).toEqual([]);
    expect(store.dex("p1")).toEqual([]);
    expect(store.cards("p2")).toHaveLength(1);
  });

  it("has today's cards counted when the count comes apart from them (migration 7)", () => {
    const before = { ...cardsSchema, migrations: cardsSchema.migrations.slice(0, 6) };
    const old = openTestDb({ identity: true, plugins: [before], clock: { now: () => now } });
    try {
      const card = (serial: string, person: string, kind: string, ago: number) =>
        old.db.run(
          "INSERT INTO cards_card (serial, person_id, kind, rarity, parts, created_at) VALUES ($serial, $person, $kind, 'N', '{}', $at)",
          { serial, person, kind, at: (Date.now() - ago) * 1000 },
        );
      card("MYR-OLD-0000-0001", "p1", "daily", 60_000);
      card("MYR-OLD-0000-0002", "p1", "drop", 60_000);
      card("MYR-OLD-0000-0003", "p1", "milestone", 60_000);
      card("MYR-OLD-0000-0004", "p2", "daily", 3 * DAY);
      migrate(old.db, [identitySchema, cardsSchema]);
      expect(old.db.all("SELECT person_id, kind FROM cards_tally ORDER BY kind")).toEqual([
        { person_id: "p1", kind: "daily" },
        { person_id: "p1", kind: "drop" },
      ]);
    } finally {
      old.close();
    }
  });

  it("merged into another keeps the cards, adds up the dex and keeps the longer pity run", () => {
    for (let i = 0; i < 3; i++) issue("a");
    issue("k");
    t.db.run(
      "INSERT INTO cards_pity (person_id, since, updated_at) VALUES ('a', 3, 1), ('k', 1, 1)",
    );
    store.merge("k", "a");
    expect(store.cards("k")).toHaveLength(4);
    expect(store.cards("a")).toEqual([]);
    expect(t.db.all("SELECT person_id, since FROM cards_pity")).toEqual([
      { person_id: "k", since: 3 },
    ]);
    expect(store.dex("k").every((e) => e.count === 4)).toBe(true);
    expect(store.dex("a")).toEqual([]);
  });

  it("merged, keeps both cards of a key they both had, only one as that key's", () => {
    issue("a", { kind: "milestone", key: "milestone:15" });
    issue("k", { kind: "milestone", key: "milestone:15" });
    store.merge("k", "a");
    const cards = store.cards("k");
    expect(cards).toHaveLength(2);
    expect(cards.filter((c) => c.issue_key === "milestone:15")).toHaveLength(1);
  });
});
