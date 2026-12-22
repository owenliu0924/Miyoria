// The cards module's card on the panel: today's draws and coins, counted over her local day, the
// pictures still to be drawn, and the day's reset as the next thing.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { heartTables } from "@miyoria/heart/person";
import { CARD_MAX_FACTS, Supervisor } from "@miyoria/runtime/kernel";
import { SqliteStore, StoreKey } from "@miyoria/store";
import type { JsonObject } from "@miyoria/types";
import { afterEach, describe, expect, it } from "vitest";
import {
  CardsModule,
  type CardWallet,
  CardWalletKey,
  cardsTables,
  PictureCardsKey,
} from "../src/index.js";

// 10:00 on 2026-11-17 at UTC+8.
const T0 = Date.UTC(2026, 10, 17, 2, 0, 0);
const DAY = 86_400_000;
let now = T0;
const clock = { now: () => now };

const payer = (person: string) => ({ person, account: { platform: "discord", id: person } });

const wallet: CardWallet = {
  async balance() {
    return 1_000;
  },
  async spend(_payer, _amount) {
    return { ok: true, receipt: "r", balance: 1_000 };
  },
  async refund() {
    return 0;
  },
};

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  now = T0;
  for (const f of cleanup.splice(0).reverse()) await f();
});

async function start(config: JsonObject = {}) {
  const pictures_dir = await mkdtemp(join(tmpdir(), "cards-"));
  cleanup.push(() => rm(pictures_dir, { recursive: true, force: true }));
  const store = await SqliteStore.open(":memory:", { plugins: [heartTables, cardsTables], clock });
  cleanup.push(() => store.close());
  const sup = new Supervisor();
  cleanup.push(() => sup.stopAll());
  sup.services.provide("app", StoreKey, store);
  sup.services.provide("economy", CardWalletKey, wallet);
  const module = new CardsModule({ clock });
  await sup.register(module, { pictures_dir, ...config }, true);
  await sup.startAll();
  return { store, sup, module };
}

describe("cards card", () => {
  it("counts today's draws and coins, and not yesterday's", async () => {
    const { store, sup, module } = await start({ draw_price: 12, draw_daily_cap: 3 });
    const pictures = sup.services.get(PictureCardsKey);
    const { pictures: tables } = store.plugin(cardsTables);
    const about = {
      title: "午睡",
      kind: "daily",
      happened_at: null,
      person: null,
      form: {},
    } as const;
    const face = { face_x: 0.5, face_y: 0.35, state: "approved" } as const;
    tables.add({ ...about, ...face, id: "a", file: "a.png", stars: 3 }, T0);
    now = T0 - DAY;
    expect((await pictures?.draw(payer("p1"), "k1"))?.ok).toBe(true);
    now = T0;
    expect((await pictures?.draw(payer("p1"), "k2"))?.ok).toBe(true);
    expect((await pictures?.draw(payer("p2"), "k3"))?.ok).toBe(true);
    const card = await module.card();
    expect(card.facts.length).toBeLessThanOrEqual(CARD_MAX_FACTS);
    expect(card.facts).toEqual([
      { label: "今天抽出", value: 2, unit: "張" },
      { label: "今天收入", value: 24, unit: "魚幣" },
      { label: "正在畫", value: expect.any(Number), unit: "張" },
    ]);
    // Her next midnight at UTC+8.
    expect(card.next).toEqual({ label: "每日重置", at: "2026-11-17T16:00:00.000Z" });
  });

  it("follows the configured offset for the day's reset", async () => {
    const { module } = await start({ utc_offset_minutes: 0 });
    expect((await module.card()).next?.at).toBe("2026-11-18T00:00:00.000Z");
  });

  it("has nothing to show before it runs, or without a store", async () => {
    expect(await new CardsModule({ clock }).card()).toEqual({ facts: [] });
    const sup = new Supervisor();
    cleanup.push(() => sup.stopAll());
    const module = new CardsModule({ clock });
    await sup.register(module, null, true);
    await sup.startAll();
    expect(await module.card()).toEqual({ facts: [] });
  });
});
