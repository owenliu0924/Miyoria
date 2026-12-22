import { WORK_BOND } from "@miyoria/commands";
import { type JsonValue, type Principal, Principals } from "@miyoria/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { type ActionRequest, type Capability, defineCapability } from "../src/index.js";
import { AMY, CTX, gate, OWEN, OWNER } from "./helpers.js";

const request = (
  capability: string,
  principal: Principal,
  args: JsonValue = {},
): ActionRequest => ({ principal, capability, args, why: null, turn: null });

const user = (who = OWEN) => Principals.user(who, CTX);

/** A capability that needs a work node, like the workspace tools. */
function workCapability(name: string, node: string, work = true): Capability {
  return defineCapability({
    name,
    summary: "test work",
    risk: "medium",
    args: z.object({}),
    permission: node,
    work,
    async execute() {
      return "worked";
    },
  }) as Capability;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("who may ask for work", () => {
  it("a member may, however well she knows them", async () => {
    const g = await gate();
    g.registry.register(workCapability("t.write", "sandbox.workspace"));
    g.authorizer.grant(OWEN, WORK_BOND);
    for (const affinity of [-100, 0, 900]) {
      g.social.set(OWEN, { affinity });
      expect((await g.registry.invoke(request("t.write", user()))).status).toBe("done");
    }
    expect(g.registry.permit(OWEN, "sandbox.code.run")).toBe("member");
    expect(g.registry.permit(OWEN, "work.delegate")).toBe("member");
    expect(g.registry.permit(OWEN, "skills.use")).toBe("member");
    // Someone her heart has no row for yet.
    g.authorizer.grant(AMY, WORK_BOND);
    expect(g.registry.permit(AMY, "sandbox.workspace")).toBe("member");
  });

  it("only the work nodes, only with work.bond, and nobody who is blocked", async () => {
    const g = await gate();
    g.authorizer.grant(OWEN, WORK_BOND);
    expect(g.registry.permit(OWEN, "test.low")).toBe("no");
    expect(g.registry.permit(OWEN, "sandbox.tool.propose")).toBe("no");
    expect(g.registry.permit(OWEN, "sandbox.workspace.all")).toBe("no");
    // Someone the owner took `work.bond` from (or a restricted role).
    g.social.set(AMY, { affinity: 900 });
    expect(g.registry.permit(AMY, "sandbox.workspace")).toBe("no");
    g.authorizer.grant(AMY, WORK_BOND);
    g.social.set(AMY, { affinity: 900, blocked: true });
    expect(g.registry.permit(AMY, "sandbox.workspace")).toBe("no");
  });

  it("whoever holds the node may", async () => {
    const g = await gate();
    g.registry.register(workCapability("t.write", "sandbox.workspace"));
    g.authorizer.grant(OWNER, "sandbox.workspace");
    expect((await g.registry.invoke(request("t.write", user(OWNER)))).status).toBe("done");
    expect(g.registry.permit(OWNER, "sandbox.workspace")).toBe("node");
  });

  it("asking for work does not move the bond", async () => {
    const g = await gate();
    g.registry.register(workCapability("t.write", "sandbox.workspace"));
    g.authorizer.grant(OWEN, WORK_BOND);
    g.social.set(OWEN, { affinity: 20 });
    const before = structuredClone(g.social.attitude(OWEN));
    for (let i = 0; i < 3; i++) await g.registry.invoke(request("t.write", user()));
    expect(g.social.attitude(OWEN)).toEqual(before);
  });
});

describe("work limits", () => {
  it("work capabilities have no cooldown: five writes in a row all pass", async () => {
    vi.useFakeTimers();
    const g = await gate();
    g.registry.register(workCapability("t.write", "sandbox.workspace"));
    g.registry.register(workCapability("t.plain", "sandbox.workspace", false));
    g.authorizer.grant(OWEN, "sandbox.workspace");
    for (let i = 0; i < 5; i++) {
      expect((await g.registry.invoke(request("t.write", user()))).status, `${i}`).toBe("done");
    }
    // The same capability without the flag still has the medium tier's cooldown.
    expect((await g.registry.invoke(request("t.plain", user()))).status).toBe("done");
    expect((await g.registry.invoke(request("t.plain", user()))).decision.reason).toContain(
      "cooling down",
    );
  });

  it("the work tier is configured apart from the medium tier, with an hourly limit per person", async () => {
    vi.useFakeTimers();
    const g = await gate();
    g.registry.register(workCapability("t.write", "sandbox.workspace"));
    g.authorizer.grant(OWEN, "sandbox.workspace");
    g.authorizer.grant(AMY, "sandbox.workspace");
    const config = g.registry.config;
    expect(config.work).toMatchObject({ cooldown_ms: 0, per_person_per_hour: 300 });
    g.registry.configure({ ...config, work: { ...config.work, per_person_per_hour: 2 } });
    expect((await g.registry.invoke(request("t.write", user()))).status).toBe("done");
    expect((await g.registry.invoke(request("t.write", user()))).status).toBe("done");
    const third = await g.registry.invoke(request("t.write", user()));
    expect(third.decision.reason).toContain("hourly limit for this person reached (2 per hour)");
    // Someone else is not held up by it.
    expect((await g.registry.invoke(request("t.write", user(AMY)))).status).toBe("done");
    vi.advanceTimersByTime(60 * 60 * 1000);
    expect((await g.registry.invoke(request("t.write", user()))).status).toBe("done");
  });
});

describe("work on_own", () => {
  const onOwn = (who: typeof OWEN | null) => Principals.self(CTX, who);

  it("asked for by someone, on_own still needs someone who may ask", async () => {
    const g = await gate();
    g.registry.register(workCapability("t.write", "sandbox.workspace"));
    g.authorizer.grant(OWEN, WORK_BOND);
    const stranger = await g.registry.invoke(request("t.write", onOwn(AMY)));
    expect(stranger.decision).toMatchObject({ stage: "permission" });
    expect((await g.registry.invoke(request("t.write", onOwn(OWEN)))).status).toBe("done");
  });

  it("her own work with nobody behind it needs nobody", async () => {
    const g = await gate();
    g.registry.register(workCapability("t.write", "sandbox.workspace"));
    expect((await g.registry.invoke(request("t.write", onOwn(null)))).status).toBe("done");
  });

  it("on_own for something that is not work keeps needing no permission", async () => {
    const g = await gate();
    expect((await g.registry.invoke(request("t.low", onOwn(AMY)))).status).toBe("done");
  });

  it("on_own in a turn nobody asked for stays requester-less, not her own account", async () => {
    const g = await gate();
    const seen: Principal[] = [];
    g.registry.register(
      defineCapability({
        name: "t.seen",
        summary: "test",
        risk: "low",
        args: z.object({}),
        permission: null,
        tool: { name: "t_seen", description: "測試。", properties: {} },
        async execute(_args, ctx) {
          seen.push(ctx.principal);
          return "ok";
        },
      }) as Capability,
    );
    const her = { platform: "discord", id: "self-bot" };
    await g.tools.get("t_seen")?.call(
      {
        turn: "01JC0000000000000000000000",
        context: CTX,
        account: her,
        principal: Principals.self(CTX, null),
        message: { context: CTX, id: "m1" },
        priority: "initiative",
        signal: new AbortController().signal,
      },
      { on_own: true },
    );
    expect(seen.at(-1)).toMatchObject({ kind: "self", requester: null });
  });
});
