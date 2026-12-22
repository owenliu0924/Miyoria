// What economy 2.0 keeps must survive a restart (documents in the store, not in memory),
// and the health table reads the real ledger.

import { ActuatorRegistry, ActuatorRegistryKey } from "@miyoria/gate/actions";
import { Supervisor } from "@miyoria/runtime/kernel";
import { PeopleStoreKey, SqliteStore } from "@miyoria/store";
import {
  AuthorizerKey,
  type JsonValue,
  ModerationKey,
  ParticipationKey,
  SocialSignalsKey,
} from "@miyoria/types";
import { describe, expect, it } from "vitest";
import { EconomyModule } from "../src/module.js";
import { CoinLedgerStoreKey, EconomyDocsKey, LedgerStatsKey } from "../src/records.js";
import { EconomyKey } from "../src/types.js";
import { economyOf, ledgerOf } from "./ledger.js";
import { ALICE, BOB, balance, rig as baseRig, DAY, fund } from "./rig.js";

/** Quests, achievements and plain play rewards are not what these sums are about. */
const config = (extra: Record<string, JsonValue> = {}) => ({
  achievement_cap: 0,
  quest_reward: 0,
  play_rewards: {},
  ...extra,
});
const rig = (extra: Record<string, JsonValue> = {}, options = {}) =>
  baseRig(config(extra), options);

describe("a restart", () => {
  it("keeps predictions and bets: a new service over the same store reads them back", async () => {
    const first = await rig({}, { durable: true });
    await fund(first, ALICE, 100);
    const opened = await first.economy.v2.openPrediction({
      question: "她這場會怎麼死",
      options: ["摔死", "餓死"],
      minutes: 30,
    });
    await first.economy.v2.placeBet(ALICE, opened.id, 1, 30, "bet-1");

    // The first service is gone; the second one only has the store.
    const second = await rig({}, { durable: true, store: first.store });
    const [seen] = await second.economy.v2.predictions(ALICE);
    expect(seen).toMatchObject({ id: opened.id, question: "她這場會怎麼死", total: 30 });
    // The bet is a document too: it still counts for the same person, and the same key is not paid twice.
    expect(seen?.my_bet).toMatchObject({ amount: 30 });
    expect(await balance(second, ALICE)).toBe(70);
    await expect(
      second.economy.v2.placeBet(ALICE, opened.id, 1, 30, "bet-1"),
    ).resolves.toBeDefined();
    expect(await balance(second, ALICE)).toBe(70);
  });

  it("keeps documents: a collectible drawn before the draw was removed is still there", async () => {
    const first = await rig({}, { durable: true });
    const at = new Date().toISOString();
    expect(
      await first.economy.docs().create({
        id: "item:old",
        kind: "item",
        owner: ALICE,
        status: "held",
        version: 1,
        data: { item: "glasses_black", rarity: "N", source: "draw" },
        created_at: at,
        updated_at: at,
      }),
    ).toBe(true);
    const held = (r: Awaited<ReturnType<typeof rig>>) =>
      r.economy.docs().list("p", "item", { owners: [ALICE], limit: 10 });

    const second = await rig({}, { durable: true, store: first.store });
    expect((await held(second)).map((d) => d.id)).toEqual(["item:old"]);
    // Without the store's documents (the in-memory fallback) a restart would forget it.
    const amnesia = await rig({}, { store: first.store });
    expect(await held(amnesia)).toEqual([]);
  });

  it("starts the module with the store's documents and provides what others call", async () => {
    const store = await SqliteStore.open(":memory:");
    try {
      const sup = new Supervisor();
      const s = sup.services;
      s.provide("kernel", CoinLedgerStoreKey, ledgerOf(store));
      s.provide("kernel", PeopleStoreKey, store.people);
      s.provide("kernel", SocialSignalsKey, { attitude: () => ({ blocked: false }) as never });
      s.provide("kernel", AuthorizerKey, { allows: () => true } as never);
      s.provide("kernel", EconomyDocsKey, economyOf(store).docs);
      s.provide("kernel", LedgerStatsKey, ledgerOf(store));
      s.provide("kernel", ModerationKey, {
        screen: () => ({ ok: true }),
        inspect: () => ({ action: "pass" }),
      } as never);
      s.provide("app", ActuatorRegistryKey, new ActuatorRegistry({ services: s, builtins: false }));
      await sup.register(new EconomyModule("p"), {}, true);
      await sup.startAll();
      try {
        const economy = s.require(EconomyKey) as unknown as { docsAreDurable: boolean };
        expect(economy.docsAreDurable).toBe(true);
        expect(s.require(ParticipationKey)).toBeDefined();
      } finally {
        await sup.stopAll();
      }
    } finally {
      await store.close();
    }
  });
});

describe("the health table over the real ledger", () => {
  it("adds up what was issued and what was spent per local day", async () => {
    const r = await rig({ health_days: 3, play_rewards: { game_join: 10 } }, { durable: true });
    await r.economy.v2.play.award(ALICE, "game_join", "g1");
    await r.economy.v2.play.award(BOB, "game_join", "g1");
    await fund(r, ALICE, 100);
    await r.economy.spend(await r.economy.holder(ALICE), 6, "shop", "x", "k1");
    r.clock.at += DAY;
    await r.economy.v2.play.award(ALICE, "game_join", "g2");

    const view = await r.economy.v2.health();
    expect(view.available).toBe(true);
    expect(view.days).toHaveLength(3);
    // `admin_adjust` is neither issued nor recovered: it is the owner moving coins by hand.
    expect(view.days.at(-2)).toMatchObject({ issued: 20, recovered: 6 });
    expect(view.days.at(-1)).toMatchObject({ issued: 10, recovered: 0 });
    expect(view.week).toMatchObject({ issued: 30, recovered: 6 });
  });
});
