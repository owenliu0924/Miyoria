// The module: what it serves, what it follows on the log, and what stays when it stops.

import { ToolRegistry, ToolRegistryKey } from "@miyoria/llm/tools";
import { Supervisor } from "@miyoria/runtime/kernel";
import { DirectivesKey, EventLogKey } from "@miyoria/types";
import { afterEach, describe, expect, it } from "vitest";
import { DirectiveModule } from "../src/index.js";
import { CTX, closeStores, ownerRule, proposal, self, world } from "./helpers.js";

const sups: Supervisor[] = [];
afterEach(async () => {
  for (const s of sups.splice(0)) await s.stopAll();
  await closeStores();
});

async function running() {
  const w = await world();
  const sup = new Supervisor();
  sups.push(sup);
  sup.services.provide("kernel", DirectivesKey, w.rules);
  sup.services.provide("kernel", EventLogKey, w.log);
  const tools = new ToolRegistry();
  sup.services.provide("kernel", ToolRegistryKey, tools);
  const module = new DirectiveModule();
  await sup.register(module, { viewer_ttl_mins: 3 }, true);
  await sup.startAll();
  return { w, sup, tools };
}

describe("module directive", () => {
  it("serves the tools and applies its config", async () => {
    const h = await running();
    expect(h.tools.names()).toEqual(["directive_add", "directive_remove"]);
    expect(h.w.rules.config.viewer_ttl_mins).toBe(3);
  });

  it("drops a proposal the moment it reaches the log", async () => {
    const h = await running();
    await ownerRule(h.w, { text: "不要逛 Wikipedia", activity: "wikipedia" });
    // Whoever wrote it: a line on the log is enough, it need not come through `propose`.
    h.w.log.append({
      kind: "proposal",
      source: "plan",
      context: CTX,
      body: {
        proposal: {
          ...proposal(h.w, { what: "想去逛網站", capability: "browse.start" }),
          id: "p1",
        },
      } as never,
    });
    await Promise.resolve();
    expect(h.w.log.recent().find((e) => e.kind === "result")?.body).toMatchObject({
      proposal: "p1",
      state: "dropped",
    });
  });

  it("stopping it takes the tools away and leaves the rules standing", async () => {
    const h = await running();
    await ownerRule(h.w, { text: "不要逛 Wikipedia", activity: "wikipedia" });
    await h.sup.stopAll();
    expect(h.tools.names()).toEqual([]);
    expect(await h.w.rules.check({ capability: "browse.start", principal: self() })).toMatchObject({
      outcome: "deny",
    });
  });
});
