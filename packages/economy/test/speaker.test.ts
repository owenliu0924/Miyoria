// Her tools for the speaker's own wallet (`checkin_for_speaker`, `check_coins`) through the real
// gate and the capability tool: whose wallet it is is always the author of the message she answers,
// and the refusals are the panel's, as data. None of them takes coins (`gift_quote` does, on the
// giver's own press).

import { ActionDeniedError, ActuatorRegistry, CapabilityTool } from "@miyoria/gate/actions";
import { getLogger, ServiceRegistry } from "@miyoria/runtime/kernel";
import { PeopleStoreKey, SqliteStore } from "@miyoria/store";
import {
  type AccountRef,
  AffectStateKey,
  AuthorizerKey,
  type ContextKey,
  type JsonValue,
  newId,
  Principals,
  SelfStateKey,
  SocialSignalsKey,
  toTimestamp,
} from "@miyoria/types";
import { afterEach, describe, expect, it } from "vitest";
import { EconomyConfigSchema } from "../src/config.js";
import { ALREADY_CHECKED_IN, EconomyService, STRANGER } from "../src/economy.js";
import { CoinLedgerStoreKey } from "../src/records.js";
import { NO_SPEAKER, speakerCapabilities } from "../src/tools.js";
import { EconomyError } from "../src/types.js";
import { ledgerOf, walletOf } from "./ledger.js";

const DAY = 86_400_000;
/** 2026-11-08 12:00 local (UTC+8). */
const T0 = Date.UTC(2026, 10, 8, 4, 0, 0);
const discord = (id: string): AccountRef => ({ platform: "discord", id });
const ALICE = discord("1");
const ALICE_TWO = discord("1b");
const BOB = discord("2");
const CAROL = discord("3"); // blocked
const DAVE = discord("4"); // never met

const TEXT: ContextKey = { platform: "discord", scope: "g", channel: "c", kind: "channel" };
const VOICE: ContextKey = { platform: "discord", scope: "g", channel: "v", kind: "voice" };

interface Rig {
  economy: EconomyService;
  store: SqliteStore;
  registry: ActuatorRegistry;
  clock: { at: number };
  hunger: { value: number };
  tool(name: string): CapabilityTool;
}

let stores: SqliteStore[] = [];
afterEach(async () => {
  for (const s of stores) await s.close();
  stores = [];
});

async function rig(): Promise<Rig> {
  const store = await SqliteStore.open(":memory:");
  stores.push(store);
  const services = new ServiceRegistry();
  const k = "test";
  services.provide(k, CoinLedgerStoreKey, ledgerOf(store));
  services.provide(k, PeopleStoreKey, store.people);
  for (const [a, name] of [
    [ALICE, "Alice"],
    [BOB, "Bob"],
    [CAROL, "Carol"],
  ] as const) {
    await store.people.upsertAccount(a, name);
  }
  const alice = await store.people.personByAccount(ALICE);
  await store.people.upsertAccount(ALICE_TWO, "Alice two");
  await store.identity.linkAccount(ALICE_TWO, alice?.id as never);
  services.provide(k, SocialSignalsKey, {
    attitude: (a: AccountRef) => ({ blocked: a.id === CAROL.id }) as never,
  });
  services.provide(k, AuthorizerKey, {
    allows: (_a: AccountRef, n: string) => n === "me.wallet",
  } as never);
  services.provide(k, AffectStateKey, { card: () => null, cards: () => [] } as never);
  const hunger = { value: 0.8 };
  services.provide(k, SelfStateKey, {
    drives: () => ({ hunger: hunger.value }),
    adjust: (d: { hunger?: number }) => {
      hunger.value = Math.min(Math.max(hunger.value + (d.hunger ?? 0), 0), 1);
    },
  } as never);
  const clock = { at: T0 };
  const economy = new EconomyService({
    config: EconomyConfigSchema.parse({ achievement_cap: 0 }),
    services,
    profile: "p",
    clock: { now: () => clock.at },
    publish: () => undefined,
    log: getLogger("test"),
  });
  const registry = new ActuatorRegistry({ services, builtins: false });
  for (const c of speakerCapabilities(economy)) registry.register(c);
  const tools = new Map<string, CapabilityTool>();
  for (const name of ["economy.checkin", "economy.look"]) {
    const capability = registry.get(name);
    if (!capability?.tool) throw new Error(`no tool for ${name}`);
    tools.set(capability.tool.name, new CapabilityTool(registry, capability));
  }
  return {
    economy,
    store,
    registry,
    clock,
    hunger,
    tool: (name) => {
      const t = tools.get(name);
      if (!t) throw new Error(`no tool ${name}`);
      return t;
    },
  };
}

async function fund(r: Rig, account: AccountRef, amount: number) {
  await ledgerOf(r.store).post({
    id: newId(),
    person: walletOf(r.store, account),
    delta: amount,
    reason: "talked",
    ref: null,
    idem_key: null,
    ts: toTimestamp(r.clock.at),
  });
}

const balance = (r: Rig, a: AccountRef) => ledgerOf(r.store).balance("p", walletOf(r.store, a));

/** A tool call in a reactive turn: `speaker` wrote message `id` in `context`. */
async function say(
  r: Rig,
  tool: string,
  speaker: AccountRef,
  id: string,
  args: Record<string, JsonValue> = {},
  context: ContextKey = TEXT,
): Promise<{ text: string; data: Record<string, JsonValue> }> {
  let data: JsonValue = null;
  const text = await r.tool(tool).call(
    {
      turn: `turn-${id}`,
      context,
      account: speaker,
      principal: Principals.user(speaker, context),
      message: { context, id },
      priority: "request",
      signal: new AbortController().signal,
      report: (d) => {
        data = d;
      },
    },
    args,
  );
  return { text, data: (data ?? {}) as Record<string, JsonValue> };
}

describe("whose wallet", () => {
  it("has no tool that charges the speaker, and no way to name another person", async () => {
    const r = await rig();
    expect(speakerCapabilities(r.economy).map((c) => c.name)).toEqual([
      "economy.checkin",
      "economy.look",
    ]);
    for (const extra of [{ to: "Alice" }, { payer: "1" }] as Record<string, JsonValue>[]) {
      await expect(
        say(r, "checkin_for_speaker", BOB, `m-${Object.keys(extra)[0]}`, extra),
      ).rejects.toBeInstanceOf(ActionDeniedError);
    }
    expect((await r.economy.wallet(ALICE)).checked_in_today).toBe(false);
  });

  it("refuses without a person speaking: her own turn, on_own, a game, the panel, no message", async () => {
    const r = await rig();
    await fund(r, ALICE, 100);
    const invoke = (
      principal: ReturnType<typeof Principals.self>,
      turn: string | null,
      message = true,
    ) =>
      r.registry.invoke({
        principal,
        capability: "economy.checkin",
        args: {},
        why: null,
        turn,
        ...(message ? { message: { context: TEXT, id: "m1" } } : {}),
      });
    const cases = [
      await invoke(Principals.self(TEXT, null), "t"),
      await invoke(Principals.self(TEXT, ALICE), "t"),
      await invoke(Principals.director(TEXT), "t"),
      await invoke(Principals.panel("api"), null),
      // A member page asks as `user` but answers no message of a turn.
      await invoke(Principals.user(ALICE, TEXT), null),
      await invoke(Principals.user(ALICE, TEXT), "t", false),
    ];
    for (const outcome of cases) expect(outcome.status).not.toBe("done");
    expect(cases.slice(0, 4).every((o) => o.status === "denied")).toBe(true);
    expect(cases.slice(4).map((o) => o.status === "failed" && o.error)).toEqual([
      NO_SPEAKER,
      NO_SPEAKER,
    ]);
    // The tool with `on_own` acts as her, not as the speaker.
    await expect(
      say(r, "checkin_for_speaker", ALICE, "m2", { on_own: true }),
    ).rejects.toBeInstanceOf(ActionDeniedError);
    expect(await balance(r, ALICE)).toBe(100);
    expect((await r.economy.wallet(ALICE)).checked_in_today).toBe(false);
  });
});

describe("voice", () => {
  it("check-in and the wallet need no confirmation", async () => {
    const r = await rig();
    const out = await say(r, "checkin_for_speaker", ALICE, "u1", {}, VOICE);
    expect(out.data).toMatchObject({ checked_in: true, gained: 10 });
    expect((await say(r, "check_coins", ALICE, "u2", {}, VOICE)).data).toMatchObject({
      balance: 10,
    });
  });
});

describe("check-in", () => {
  it("is once per local day across the panel and her tool, for every account of the person", async () => {
    const r = await rig();
    await r.economy.checkin(ALICE); // the panel
    const tool = await say(r, "checkin_for_speaker", ALICE, "m1");
    expect(tool.data).toMatchObject({
      accepted: false,
      reason: "already",
      message: ALREADY_CHECKED_IN,
    });
    const two = await say(r, "checkin_for_speaker", ALICE_TWO, "m2");
    expect(two.data).toMatchObject({ reason: "already" });
    r.clock.at += DAY;
    const next = await say(r, "checkin_for_speaker", ALICE, "m3");
    expect(next.data).toMatchObject({ checked_in: true, gained: 10, streak: 2, balance: 20 });
    await expect(r.economy.checkin(ALICE)).rejects.toBeInstanceOf(EconomyError);
    expect(await balance(r, ALICE)).toBe(20);
    const dave = await say(r, "checkin_for_speaker", DAVE, "m4");
    expect(dave.data).toMatchObject({ reason: "stranger", message: STRANGER });
  });
});

describe("the wallet", () => {
  it("is the speaker's own and nobody else's", async () => {
    const r = await rig();
    await fund(r, ALICE, 500);
    await fund(r, BOB, 7);
    const bob = await say(r, "check_coins", BOB, "m1", { about: "me" });
    expect(bob.data).toMatchObject({ balance: 7, checked_in_today: false });
    expect(bob.text).toContain("7");
    expect(bob.text).not.toContain("500");
    expect(JSON.stringify(bob.data)).not.toContain("500");
    const checkin = (bob.data.can_still_earn as { reason: string; left: number }[]).find(
      (l) => l.reason === "checkin",
    );
    expect(checkin?.left).toBe(10);
    await expect(say(r, "check_coins", BOB, "m2", { who: "Alice" })).rejects.toBeInstanceOf(
      ActionDeniedError,
    );
    const dave = await say(r, "check_coins", DAVE, "m3", { about: "me" });
    expect(dave.data).toMatchObject({ has_wallet: false });
    expect(dave.data).not.toHaveProperty("balance");
  });
});

describe("check_coins", () => {
  it("shows the asker their own balance and the shop, and nobody else's", async () => {
    const r = await rig();
    await fund(r, ALICE, 123);
    await fund(r, BOB, 4567);
    const out = await say(r, "check_coins", ALICE, "m1");
    expect(out.data).toMatchObject({ has_wallet: true, balance: 123 });
    expect(out.text).toContain("有 123");
    expect(out.text).toContain("今天還沒簽到");
    expect(out.text).toContain("送她東西:一碗白飯 10");
    expect(out.text).toContain("直播:");
    expect(out.text).toContain("卡片:");
    expect(out.text).toContain("其他:今日籤詩");
    expect(out.text).toContain("/me wallet");
    expect(out.text).not.toContain("4567");
    expect(JSON.stringify(out.data)).not.toContain("4567");
    // Naming a person is not an option.
    await expect(say(r, "check_coins", ALICE, "m2", { to: "Bob" })).rejects.toBeInstanceOf(
      ActionDeniedError,
    );
  });

  it("marks what cannot be bought right now, with the reason", async () => {
    const r = await rig();
    await fund(r, ALICE, 5);
    (r.economy.config as { feed_hunger_cap: number }).feed_hunger_cap = 0;
    const out = await say(r, "check_coins", ALICE, "m1");
    expect(out.text).toContain("一碗白飯 10(現在不行:你今天餵夠了)");
    expect(out.text).toContain("魚幣不夠");
    const rice = (out.data.shop as { id: string; available: boolean; why: string }[]).find(
      (i) => i.id === "rice",
    );
    expect(rice).toMatchObject({ available: false, why: "你今天餵夠了" });
  });

  it("gives only the shop to a stranger or a blocked person", async () => {
    const r = await rig();
    for (const [who, id] of [
      [DAVE, "s1"],
      [CAROL, "s2"],
    ] as const) {
      const out = await say(r, "check_coins", who, id);
      expect(out.data).toMatchObject({ has_wallet: false });
      expect(out.data).not.toHaveProperty("balance");
      expect(out.text).toContain("看不到對方的錢包");
      expect(out.text).toContain("一碗白飯 10");
      expect(out.text).not.toContain("現在不行");
    }
  });

  it("gives only the shop without a person asking", async () => {
    const r = await rig();
    await fund(r, ALICE, 123);
    const o = await r.registry.invoke({
      principal: Principals.panel("api"),
      capability: "economy.look",
      args: {},
      why: null,
      turn: null,
    });
    if (o.status === "done") {
      expect(JSON.stringify(o.result)).not.toContain("123");
      expect(JSON.stringify(o.result)).toContain("沒有錢包");
    } else {
      expect(o.status).toBe("denied");
    }
  });

  it("about: shop leaves the wallet out, about: me leaves the shop out", async () => {
    const r = await rig();
    await fund(r, ALICE, 50);
    const shop = await say(r, "check_coins", ALICE, "m1", { about: "shop" });
    expect(shop.text).not.toContain("有 50");
    expect(shop.text).toContain("商店");
    const me = await say(r, "check_coins", ALICE, "m2", { about: "me" });
    expect(me.text).toContain("有 50");
    expect(me.text).not.toContain("商店");
  });
});
