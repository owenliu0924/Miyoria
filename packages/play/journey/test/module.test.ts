// Module `journey` on a real supervisor: she goes by her tool, holds still while she is in voice, and
// what she says at a find reaches the channel through the gate, and her life log.

import { ActuatorRegistry, ActuatorRegistryKey } from "@miyoria/gate/actions";
import { ToolRegistry } from "@miyoria/llm/tools";
import { Supervisor } from "@miyoria/runtime/kernel";
import { StoreKey } from "@miyoria/store";
import { openTestDb } from "@miyoria/store/testing";
import {
  ActivityManagerKey,
  HouseKey,
  LifeLogKey,
  PlatformSinksKey,
  Principals,
  PromptContributors,
  PromptContributorsKey,
  toTimestamp,
} from "@miyoria/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { giftSchema } from "../../../economy/src/gift-migrations.js";
import {
  JourneyKey,
  JourneyModule,
  JourneyWriterKey,
  journeySchema,
  journeyTables,
  THINK_EVERY_MS,
} from "../src/index.js";

const HOUR = 3_600_000;
/** 12:00 where she lives. */
const T0 = Date.UTC(2026, 11, 22, 4);
const CTX = { platform: "discord", scope: "1", channel: "9", kind: "channel" as const };
const ANN = { platform: "discord", id: "1" };

afterEach(() => vi.useRealTimers());

async function boot(channel: string) {
  vi.useFakeTimers({ now: T0 });
  const t = openTestDb({ identity: true, plugins: [giftSchema, journeySchema] });
  const s = new Supervisor();
  const tools = new ToolRegistry();
  const prompts = new PromptContributors();
  const sent: unknown[] = [];
  const life: unknown[] = [];
  let presence: object = { type: "none" };
  s.services.provide(
    "app",
    ActuatorRegistryKey,
    new ActuatorRegistry({
      services: s.services,
      tools,
      publish: s.bus.publisher("actions"),
      builtins: false,
    }),
  );
  s.services.provide("app", StoreKey, {
    plugin: () => journeyTables.open({ db: t.db } as never),
  } as never);
  s.services.provide("app", ActivityManagerKey, {
    snapshot: () => ({ presence, activity: { type: "idle" }, broadcast: { type: "off" } }),
  } as never);
  s.services.provide("app", PromptContributorsKey, prompts);
  s.services.provide("app", LifeLogKey, { record: (e: unknown) => life.push(e) } as never);
  s.services.provide("app", PlatformSinksKey, {
    get: () => ({ send: async (_: unknown, m: { text: string }) => void sent.push(m.text) }),
  } as never);
  s.services.provide("app", HouseKey, {
    things: () => [{ id: "g1", name: "橡皮鴨", at: toTimestamp(T0), person: null }],
  });
  s.services.provide("app", JourneyWriterKey, {
    decide: async () => ({ choice: "stay", km: null }),
    atFind: async () => "摸了一下木桿,好冰。",
    goodNight: async () => "晚安。",
  });
  await s.register(new JourneyModule(), { channel }, true);
  await s.startAll();
  const go = (where: string) =>
    tools.get("journey_go")?.call(
      {
        turn: "t1",
        context: CTX,
        account: ANN,
        principal: Principals.user(ANN, CTX),
        message: { context: CTX, id: "m1" },
        priority: "direct",
        signal: new AbortController().signal,
      } as never,
      { where } as never,
    );
  const stop = async () => {
    await s.stopAll();
    t.close();
  };
  const hold = (next: object) => {
    presence = next;
  };
  return { s, go, sent, life, prompts, stop, hold };
}

describe("module journey", () => {
  it("walks her, stops while she is in voice, and says what she found once she is out", async () => {
    const m = await boot("discord:1:2");
    try {
      expect(JSON.stringify(await m.go("north"))).toContain("還沒發生");
      await vi.advanceTimersByTimeAsync(HOUR);
      const journey = m.s.services.get(JourneyKey);
      expect(journey?.view().km).toBeCloseTo(3, 0);
      m.hold({ type: "voice" });
      await vi.advanceTimersByTimeAsync(HOUR);
      expect(journey?.view()).toMatchObject({ pause: "talking", walking: false, finds: [] });
      m.hold({ type: "none" });
      await vi.advanceTimersByTimeAsync(0.5 * HOUR + 2 * THINK_EVERY_MS);
      expect(m.sent).toEqual(["摸了一下木桿,好冰。"]);
      expect(m.life).toMatchObject([
        { id: "journey:pole", activity: "journey", what: expect.stringContaining("木桿") },
      ]);
      const said = await m.prompts.all()[0]?.contribute({ context: CTX } as never);
      expect(JSON.stringify(said)).toContain("離家北邊約 4 公里");
      expect(JSON.stringify(said)).toContain("「橡皮鴨」");
    } finally {
      await m.stop();
    }
  });

  it("walks without a channel too, and posts nothing", async () => {
    const m = await boot("general");
    try {
      await m.go("north");
      await vi.advanceTimersByTimeAsync(2 * HOUR);
      expect(m.life).toHaveLength(1);
      expect(m.sent).toEqual([]);
    } finally {
      await m.stop();
    }
  });
});
