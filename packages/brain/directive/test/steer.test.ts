// Steer against the real rules and the real gate (§10.6 rule 5): the goal is checked as it would be
// after the patch, so a steer cannot turn an allowed task into a forbidden one.

import { defineCapability } from "@miyoria/gate/actions";
import {
  eventEnvelope,
  type JsonObject,
  newId,
  Principals,
  type Publish,
  publishTaskEvent,
  type SteerableTask,
  type SteerReceipt,
  type TaskSteer,
  toTimestamp,
} from "@miyoria/types";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { ActivityConfigSchema, ActivityService, GatePort } from "../../activity/src/index.js";
import { CTX, closeStores, ownerRule, type World, world } from "./helpers.js";

afterEach(closeStores);

/** An executor that runs searches, steerable through its own gated capability. */
const OWNER_ID = "ext.demo";
const STEER_CAPABILITY = "ext.demo.steer";

interface Desk {
  w: World;
  service: ActivityService;
  /** What reached the executor. */
  steers: TaskSteer[];
  steer(patch: JsonObject): Promise<SteerReceipt>;
}

async function desk(): Promise<Desk> {
  const w = await world();
  const steers: TaskSteer[] = [];
  // The steer capability hands the steer to the executor, as a real one does.
  w.registry.register(
    defineCapability({
      name: STEER_CAPABILITY,
      summary: "調整進行中的搜尋",
      risk: "low",
      args: z.looseObject({}),
      permission: null,
      async execute(args) {
        const steer = (args as { steer?: TaskSteer }).steer;
        if (steer !== undefined) steers.push(steer);
        return { text: "ok", data: null };
      },
    }),
  );
  let service!: ActivityService;
  service = new ActivityService({
    port: new GatePort(w.services),
    services: w.services,
    clock: { now: w.now },
    config: ActivityConfigSchema.parse({}),
    publish: (definition, data, ...meta) => {
      queueMicrotask(() => service.observe(eventEnvelope("activity", definition, data, ...meta)));
    },
  });
  // A running task that searches the news, as the executor told it.
  const running: SteerableTask = { goal: "search", args: { query: "news" } };
  service.registerRoute(OWNER_ID, {
    capability: STEER_CAPABILITY,
    live: (task) => (task === "t1" ? running : null),
    args: (steer, patched) => ({
      call: { action: patched.goal, args: patched.args },
      steer: { id: steer.id, task: steer.task, patch: steer.patch, why: steer.why },
    }),
  });
  service.track(OWNER_ID, { id: "t1", goal: "search", args: { query: "news" }, budget_s: 240 });
  const observe: Publish = (definition, data, ...meta) =>
    service.observe(eventEnvelope("ext", definition, data, ...meta));
  publishTaskEvent(observe, OWNER_ID, {
    type: "started",
    task: "t1",
    goal: "search",
    at: toTimestamp(w.now()),
  });
  return {
    w,
    service,
    steers,
    steer: (patch) =>
      service.steer({
        owner: OWNER_ID,
        principal: Principals.self(CTX),
        steer: { id: newId(), task: "t1", patch, why: "主線判斷", cause: "e1" },
      }),
  };
}

describe("a steer", () => {
  it("that patches an allowed goal into a denied one is refused before the executor", async () => {
    const d = await desk();
    await ownerRule(d.w, { text: "不要查天氣", activity: "weather" });
    const receipt = await d.steer({ query: "weather_tomorrow" });
    expect(receipt).toMatchObject({ status: "rejected", reason: "rule" });
    if (receipt.status === "rejected") expect(receipt.detail).toContain("不要查天氣");
    expect(d.steers).toEqual([]);
  });

  it("cannot hide the word in a new key, a nested value or another spelling", async () => {
    const d = await desk();
    await ownerRule(d.w, { text: "不要查天氣", activity: "weather" });
    const hidden: JsonObject[] = [
      { goal: "WEATHER" },
      { plan: { steps: [{ query: "Wea ther" }] } },
      { ｗｅａｔｈｅｒ: true },
      { target: "wea\u200bther_today" },
    ];
    for (const patch of hidden) {
      const receipt = await d.steer(patch);
      expect(receipt, JSON.stringify(patch)).toMatchObject({ status: "rejected", reason: "rule" });
    }
    expect(d.steers).toEqual([]);
  });

  it("that stays inside the rules goes through, and keeps the task", async () => {
    const d = await desk();
    await ownerRule(d.w, { text: "不要查天氣", activity: "weather" });
    expect(await d.steer({ query: "sports" })).toMatchObject({
      status: "accepted",
      budget_s: 240,
    });
    expect(d.steers).toHaveLength(1);
  });

  it("of an executor the owner forbade is refused whatever it asks for", async () => {
    const d = await desk();
    await ownerRule(d.w, { text: "不要用 demo", activity: "demo" });
    expect(await d.steer({ query: "sports" })).toMatchObject({
      status: "rejected",
      reason: "rule",
    });
    expect(d.steers).toEqual([]);
  });

  it("is stopped by a rule on its steer capability", async () => {
    const d = await desk();
    await ownerRule(d.w, { text: "不准調整", capability: "ext.demo.*" });
    expect(await d.steer({ query: "sports" })).toMatchObject({
      status: "rejected",
      reason: "rule",
    });
  });

  it("cannot wait for an approval: require_approval refuses it", async () => {
    const d = await desk();
    await ownerRule(d.w, { text: "查體育要先問", activity: "sports" }, "require_approval");
    expect(await d.steer({ query: "sports" })).toMatchObject({
      status: "rejected",
      reason: "rule",
    });
    expect(d.steers).toEqual([]);
  });

  it("fails closed when the store cannot answer", async () => {
    const d = await desk();
    d.w.flaky.fail = true;
    const receipt = await d.steer({ query: "sports" });
    expect(receipt).toMatchObject({ status: "rejected", reason: "rule" });
    if (receipt.status === "rejected") expect(receipt.detail).toContain("讀不到規則");
    expect(d.steers).toEqual([]);
  });

  it("a rule added after the steer's own check still meets the gate", async () => {
    const d = await desk();
    await ownerRule(d.w, { text: "不要查天氣", activity: "weather" });
    // What the gate sees of a steer that went around the desk.
    const outcome = await d.w.registry.invoke({
      principal: Principals.self(CTX),
      capability: STEER_CAPABILITY,
      args: {
        call: { action: "search", args: { query: "weather_tomorrow" } },
        steer: { id: "s1", task: "t1", patch: { query: "weather_tomorrow" }, why: "x" },
      },
      why: null,
      turn: null,
    });
    expect(outcome).toMatchObject({ status: "denied", decision: { stage: "directive" } });
  });
});
