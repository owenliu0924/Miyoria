// Module `activity` with the real actuator registry and gate port: her tool is routed through
// the manager after the gate, the manager runs the capability as its task's step (`ctx.task`),
// and the notice goes back to her turn.

import { ActuatorRegistry, ActuatorRegistryKey, defineCapability } from "@miyoria/gate/actions";
import { ToolRegistry } from "@miyoria/llm/tools";
import { Supervisor } from "@miyoria/runtime/kernel";
import {
  ActivityManagerKey,
  type ContextKey,
  type Envelope,
  Events,
  Principals,
} from "@miyoria/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ActivityModule } from "../src/index.js";

const CTX: ContextKey = { platform: "discord", scope: "g1", channel: "c1", kind: "channel" };
const OWEN = { platform: "discord", id: "100" };

const sups: Supervisor[] = [];
afterEach(async () => {
  for (const s of sups.splice(0)) await s.stopAll();
});

describe("activity module", () => {
  it("routes her stage_scene through the manager and tells her when it is done", async () => {
    const sup = new Supervisor();
    sups.push(sup);
    const tools = new ToolRegistry();
    const registry = new ActuatorRegistry({
      services: sup.services,
      tools,
      publish: sup.bus.publisher("actions"),
      builtins: false,
    });
    sup.services.provide("app", ActuatorRegistryKey, registry);
    const tasks: (string | null)[] = [];
    registry.register(
      defineCapability<{ name?: string | null }>({
        name: "stage.scene",
        summary: "切換場景",
        risk: "low",
        args: z.object({ name: z.string().nullish() }),
        permission: null,
        tool: { name: "stage_scene", description: "切換場景。", properties: {} },
        activity: (args) => [
          { type: "scene_override", scene: args.name ?? "聊天", duration_ms: 60_000 },
        ],
        async execute(_args, ctx) {
          tasks.push(ctx.task ?? null);
          await new Promise((resolve) => setTimeout(resolve, 20));
          return "切好了";
        },
      }),
    );
    const notices: Envelope[] = [];
    const sub = sup.bus.subscribe(Events.AgentNotice.type);
    void (async () => {
      for await (const env of sub) notices.push(env);
    })();
    await sup.register(new ActivityModule(), null, true);
    await sup.startAll();
    expect(registry.routesActivity).toBe(true);

    const answer = await tools.get("stage_scene")?.call(
      {
        turn: "t1",
        context: CTX,
        account: OWEN,
        principal: Principals.user(OWEN, CTX),
        message: { context: CTX, id: "m1" },
        priority: "direct",
        signal: new AbortController().signal,
      },
      { name: "唱歌" },
    );
    expect(answer).toMatch(/切到場景 唱歌:開始了\(task/);
    const manager = sup.services.require(ActivityManagerKey);
    expect(manager.snapshot().override).toMatchObject({ scene: "唱歌" });
    await vi.waitFor(() => expect(manager.tasks(1)[0]?.status).toBe("done"));
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toBe(manager.tasks(1)[0]?.id);
    await vi.waitFor(() => expect(notices).toHaveLength(1));
    expect(notices[0]?.data).toMatchObject({
      turn: "t1",
      context: CTX,
      ok: true,
      text: "切到場景 唱歌了。",
    });

    await sup.stopAll();
    expect(registry.routesActivity).toBe(false);
  });
});
