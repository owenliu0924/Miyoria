// Module `cards`: it provides `CardsKey` and `PictureCardsKey` over the store's tables, pays through
// whatever wallet `CardWalletKey` holds at the time, takes its numbers from `[modules.cards]`, has
// the five-star pictures drawn, and says where a card was drawn that its picture is done.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReplySinkKey } from "@miyoria/commands";
import { heartTables } from "@miyoria/heart/person";
import { LlmRouterKey } from "@miyoria/llm/llm";
import { Supervisor } from "@miyoria/runtime/kernel";
import { SqliteStore, StoreKey } from "@miyoria/store";
import { EventLogKey, type JsonObject } from "@miyoria/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CardFacesKey,
  CardService,
  CardsKey,
  CardsModule,
  type CardsModuleOptions,
  type CardWallet,
  CardWalletKey,
  cardRelationship,
  cardsConfig,
  cardsTables,
  PictureArtistKey,
  PictureCardsKey,
  PictureFiles,
  PictureService,
} from "../src/index.js";

const T0 = Date.UTC(2026, 10, 17, 2, 0, 0);
const clock = { now: () => T0 };
const FACE = {
  name: "小明",
  avatar_url: null,
  call_name: null,
  line: null,
  stamp: null,
  fields: [],
  number: 1,
};

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const f of cleanup.splice(0).reverse()) await f();
});

async function folder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "cards-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function start(config: JsonObject = {}, options: CardsModuleOptions = {}) {
  const pictures_dir = await folder();
  const store = await SqliteStore.open(":memory:", { plugins: [heartTables, cardsTables], clock });
  cleanup.push(() => store.close());
  const sup = new Supervisor();
  cleanup.push(() => sup.stopAll());
  sup.services.provide("app", StoreKey, store);
  await sup.register(new CardsModule({ clock, ...options }), { pictures_dir, ...config }, true);
  await sup.startAll();
  /** Puts an approved picture in the pool. */
  const add = (id: string, stars: 3 | 4) =>
    store.plugin(cardsTables).pictures.add(
      {
        id,
        file: `${id}.png`,
        stars,
        title: id,
        kind: "daily",
        happened_at: "2026-11-01",
        person: null,
        face_x: 0.5,
        face_y: 0.35,
        state: "approved",
        form: {},
      },
      T0,
    );
  return { store, sup, add };
}

function walletWith(coins: number): CardWallet & { spent: number } {
  return {
    spent: 0,
    async balance() {
      return coins;
    },
    async spend(_payer, amount) {
      if (coins < amount) return { ok: false, reason: "insufficient", balance: coins };
      coins -= amount;
      this.spent += amount;
      return { ok: true, receipt: "r", balance: coins };
    },
    async refund() {
      return 0;
    },
  };
}

const payer = (person: string) => ({ person, account: { platform: "discord", id: person } });

describe("module cards", () => {
  it("draws a picture card through the wallet it finds", async () => {
    const { sup, add } = await start({ draw_price: 12, draw_daily_cap: 2 });
    add("nap", 3);
    const cards = sup.services.get(PictureCardsKey);
    expect(await cards?.draw(payer("p1"), "k1")).toMatchObject({ ok: false, reason: "no_wallet" });
    const wallet = walletWith(100);
    sup.services.provide("economy", CardWalletKey, wallet);
    expect((await cards?.draw(payer("p1"), "k1"))?.ok).toBe(true);
    expect((await cards?.draw(payer("p1"), "k2"))?.ok).toBe(true);
    expect(await cards?.draw(payer("p1"), "k3")).toMatchObject({ ok: false, reason: "daily_cap" });
    expect(wallet.spent).toBe(24);
  });

  it("has a five-star picture drawn, and says so where the card was drawn", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const { sup, store, add } = await start(
      { draw_price: 0, star_weights: { s3: 0, s4: 0, s5: 1 } },
      { draw: async () => png, drawEveryMs: 5 },
    );
    add("nap", 3);
    const posted: { context: unknown; reply: unknown }[] = [];
    sup.services.provide("discord", ReplySinkKey, {
      platform: "discord",
      sendDirect: async () => ({}) as never,
      sendCard: async (context, reply) => {
        posted.push({ context, reply });
        return {} as never;
      },
    });
    const mei = await store.people.upsertAccount({ platform: "discord", id: "123" }, "小美");
    const cards = sup.services.get(PictureCardsKey);
    const place = { platform: "discord", scope: "g1", channel: "c1", kind: "channel" as const };
    const drawn = await cards?.draw(payer(mei), "k1", place);
    expect(drawn).toMatchObject({ ok: true, copy: { stars: 5, picture: null } });
    // Nobody to think of it yet: it waits.
    await new Promise((r) => setTimeout(r, 30));
    expect(cards?.view(mei).drawing).toHaveLength(1);
    sup.services.provide("api", PictureArtistKey, {
      thinkOfDay: async () => null,
      think: async () => ({
        title: "只給你看",
        kind: "own",
        form: {
          style: "deluxe",
          outfit: "maid",
          action: "waves with one hand",
          face: "smug",
          place: "by the window",
          props: [],
          others: "none",
          others_do: "",
          light: "morning",
          camera: "eye_level",
        },
      }),
    });
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(cards?.view(mei).pictures[0]?.picture).toMatchObject({ title: "只給你看", number: 1 });
    expect(posted[0]?.context).toEqual(place);
    // Whose it is and that it is done, not what is on it.
    expect(JSON.stringify(posted[0]?.reply)).toContain("<@123>");
    expect(JSON.stringify(posted[0]?.reply)).not.toContain("只給你看");
  });

  it("gives back what a card never written was charged, once the economy is up", async () => {
    const store = await SqliteStore.open(":memory:", {
      plugins: [heartTables, cardsTables],
      clock,
    });
    cleanup.push(() => store.close());
    const tables = store.plugin(cardsTables);
    const mei = await store.people.upsertAccount({ platform: "discord", id: "a1" }, "小美");
    // A try charged three minutes ago, and Core stopped before the card was written.
    tables.reserve(mei, "daily:k1", "MYR-KEPT-0000-0001", T0 - 3 * 60_000);
    // One a second ago is still going: it is left alone.
    tables.reserve(mei, "daily:k2", "MYR-KEPT-0000-0002", T0 - 1_000);
    const refunds: unknown[] = [];
    const wallet: CardWallet = {
      ...walletWith(0),
      async refund(p, key) {
        refunds.push([p, key]);
        return 30;
      },
    };
    const sup = new Supervisor();
    cleanup.push(() => sup.stopAll());
    sup.services.provide("app", StoreKey, store);
    await sup.register(
      new CardsModule({ clock, settleEveryMs: 10 }),
      { pictures_dir: await folder() },
      true,
    );
    await sup.startAll();
    // The economy is not up yet: the row waits for a later pass.
    await new Promise((r) => setTimeout(r, 40));
    expect(tables.pending()).toHaveLength(2);
    sup.services.provide("economy", CardWalletKey, wallet);
    await vi.waitFor(() => expect(tables.pending()).toHaveLength(1));
    expect(tables.pending()[0]?.serial).toBe("MYR-KEPT-0000-0002");
    expect(refunds).toEqual([
      [{ person: mei, account: { platform: "discord", id: "a1" } }, "MYR-KEPT-0000-0001"],
    ]);
    // Later passes give nothing twice.
    await new Promise((r) => setTimeout(r, 40));
    expect(refunds).toHaveLength(1);
  });

  it("puts a person's cards in the relationships data category: exported and wiped with it", async () => {
    const { sup, store, add } = await start({ draw_price: 0 }, { random: () => 0 });
    add("nap", 3);
    const cards = sup.services.get(CardsKey);
    await cards?.issueMilestone("p1", { min: 15, label: "朋友" }, async () => ({
      face: FACE,
      relationship: cardRelationship(null),
    }));
    const pictures = sup.services.get(PictureCardsKey);
    await pictures?.draw(payer("p1"), "k1");
    const exported = await store.profileData.export("p", ["relationships"]);
    expect(JSON.stringify(exported)).toContain("cards_card");
    const counts = await store.profileData.wipe("p", ["relationships"]);
    expect(counts).toMatchObject({ cards_card: 1, cards_copy: 1, cards_luck: 1 });
    expect(cards?.cards("p1")).toEqual([]);
    expect(pictures?.view("p1").pictures).toEqual([]);
    // The pool is nobody's and stays.
    expect(pictures?.list()).toHaveLength(1);
    // The catalogue is not anyone's data and stays.
    expect(cards?.catalogue().length).toBeGreaterThan(0);
  });

  it("writes her line on keepsake cards in the background, only with a model and the budget", async () => {
    const { sup, store } = await start({}, { keepsakeFirstMs: 5, keepsakeEveryMs: 10 });
    const tables = store.plugin(cardsTables);
    const service = new CardService(tables, {
      config: cardsConfig(),
      clock,
      migrated: () => true,
    });
    for (const p of ["p1", "p2"]) {
      await service.keepsake(p, async () => ({ face: FACE, relationship: cardRelationship(null) }));
    }
    const asked: string[] = [];
    const told: string[] = [];
    sup.services.provide("api", CardFacesKey, {
      async face(person) {
        asked.push(person);
        return { face: { ...FACE, line: "老朋友,好久不見" }, relationship: cardRelationship(null) };
      },
      rewritten: (serial) => told.push(serial),
    });
    // No model: nothing is asked for.
    await new Promise((r) => setTimeout(r, 40));
    expect(asked).toEqual([]);
    // A model whose day's budget is used up: still nothing.
    const budget = { state: "degraded" as "ok" | "degraded" | "exhausted" };
    sup.services.provide("llm", LlmRouterKey, { budgetState: () => budget.state } as never);
    await new Promise((r) => setTimeout(r, 40));
    expect(asked).toEqual([]);
    budget.state = "ok";
    await vi.waitFor(() => expect(tables.keepsakesWithoutLine(10)).toEqual([]));
    expect(asked.sort()).toEqual(["p1", "p2"]);
    expect(told).toHaveLength(2);
    expect(tables.cards("p1")[0]?.face.line).toBe("老朋友,好久不見");
    // Later passes ask for nothing more.
    await new Promise((r) => setTimeout(r, 40));
    expect(asked).toHaveLength(2);
  });

  it("leaves a charged card's serial through a wipe of the relationships, for the settling", async () => {
    const { store } = await start();
    const tables = store.plugin(cardsTables);
    const mei = await store.people.upsertAccount({ platform: "discord", id: "a1" }, "小美");
    tables.reserve(mei, "daily:k1", "MYR-KEPT-0000-0001", T0 - 3 * 60_000);
    const counts = await store.profileData.wipe("p", ["relationships"]);
    expect(counts).not.toHaveProperty("cards_pending");
    expect(tables.pending()).toHaveLength(1);
    // The settling gives back what was charged under it, then the row goes.
    const refunds: string[] = [];
    const service = new PictureService(tables, {
      config: cardsConfig(),
      clock,
      files: new PictureFiles(await folder()),
      artist: () => null,
      draw: async () => new Uint8Array(),
      wallet: () => ({
        ...walletWith(0),
        async refund(_p, key) {
          refunds.push(key);
          return 30;
        },
      }),
      account: async () => ({ platform: "discord", id: "a1" }),
    });
    expect(await service.settlePending()).toMatchObject({ refunded: 1 });
    expect(refunds).toEqual(["MYR-KEPT-0000-0001"]);
    expect(tables.pending()).toEqual([]);
    // A wipe of the people takes it, with the persons and their wallets.
    tables.reserve(mei, "daily:k2", "MYR-KEPT-0000-0002", T0);
    expect(await store.profileData.wipe("p", ["people"])).toMatchObject({ cards_pending: 1 });
    expect(tables.pending()).toEqual([]);
  });

  it("gives a milestone card for each tier a bond enters, once, with her words when it can", async () => {
    const { sup, store } = await start();
    const heart = store.plugin(heartTables).people;
    const cards = sup.services.get(CardsKey);
    const mei = await store.people.upsertAccount({ platform: "discord", id: "a1" }, "小美");
    // Without the api's words: their name, nothing she wrote.
    heart.adminSet(mei, "bond", 50, { now: T0 });
    await vi.waitFor(() => expect(cards?.cards(mei)).toHaveLength(2));
    const first = cards?.cards(mei) ?? [];
    expect(first.map((c) => [c.kind, c.issue_key, c.price, c.face.name]).sort()).toEqual([
      ["milestone", "milestone:15", 0, "小美"],
      ["milestone", "milestone:45", 0, "小美"],
    ]);
    // Down and up again: nothing new. A new tier, with the api's words and the anchor's memory.
    const asked: unknown[] = [];
    sup.services.provide("api", CardFacesKey, {
      async face(person, occasion) {
        asked.push(occasion);
        return {
          face: { ...FACE, line: "那天一起看完了流星" },
          relationship: cardRelationship(heart.get(person)),
        };
      },
    });
    heart.adminSet(mei, "bond", 10, { now: T0 });
    heart.adminSet(mei, "bond", 119, { now: T0 });
    heart.setAnchor(mei, {
      tier: 120,
      note_ref: "n1",
      quote: "一起看流星",
      at: "2026-11-17T02:00:00.000Z",
      by: "reflect",
    });
    heart.adminSet(mei, "bond", 121, { now: T0 });
    await vi.waitFor(() => expect(cards?.cards(mei)).toHaveLength(4));
    expect(asked).toEqual([
      { kind: "milestone", tier: "摯友", scene: null },
      { kind: "milestone", tier: "知心", scene: "一起看流星" },
    ]);
    const known = cards?.cards(mei).find((c) => c.issue_key === "milestone:120");
    expect(known?.face.line).toBe("那天一起看完了流星");
  });

  it("gives a keepsake to someone the heart's migration brought over, and to nobody else", async () => {
    const notes: unknown[] = [];
    const { sup, store } = await start();
    sup.services.provide("facts", EventLogKey, { observe: (o: unknown) => notes.push(o) } as never);
    const heart = store.plugin(heartTables).people;
    const cards = sup.services.get(CardsKey);
    heart.edit("old", {}, { now: T0 });
    const row = heart.get("old");
    if (row === null) throw new Error("no row");
    heart.upsert({ ...row, legacy: { migrated_at: "2026-11-17T02:00:00.000Z" } });
    heart.edit("new", {}, { now: T0 });
    const words = async () => ({ face: FACE, relationship: cardRelationship(null) });
    expect((await cards?.keepsake("old", words))?.ok).toBe(true);
    expect(await cards?.keepsake("new", words)).toEqual({ ok: false, reason: "not_eligible" });
    expect(cards?.cards("old").map((c) => c.kind)).toEqual(["keepsake"]);
    // She is not told of it, and nobody is sent anything.
    expect(notes).toEqual([]);
  });

  it("tells her of a four-star card as a note she may react to, and not of a three-star one", async () => {
    const notes: { source: string; silent: boolean; summary: string; attention_key: string }[] = [];
    const log = { observe: (o: (typeof notes)[number]) => notes.push(o) };
    const rolls = [0, 0, 0.8, 0];
    const { sup, store, add } = await start(
      { draw_price: 0 },
      { random: () => rolls.shift() ?? 0 },
    );
    add("nap", 3);
    add("party", 4);
    sup.services.provide("facts", EventLogKey, log as never);
    const mei = await store.people.upsertAccount({ platform: "discord", id: "a1" }, "小美");
    const cards = sup.services.get(PictureCardsKey);
    await cards?.draw(payer(mei), "k1");
    const rare = await cards?.draw(payer(mei), "k2");
    if (!rare?.ok) throw new Error("refused");
    expect(rare.copy.stars).toBe(4);
    await vi.waitFor(() =>
      expect(notes).toEqual([
        expect.objectContaining({
          source: "cards.drawn",
          silent: false,
          attention_key: `cards:${rare.copy.serial}`,
          summary: expect.stringMatching(/^小美 自己抽卡,抽到四星的「party」.*不是你抽的/),
        }),
      ]),
    );
  });
});
