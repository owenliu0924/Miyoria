// The three layers on the real action path: what the gate does with a rule, who it binds, and what
// disappears from the tool list. And what an unclear statement comes back as.

import { defineCapability } from "@miyoria/gate/actions";
import { type Tool, ToolRegistryKey } from "@miyoria/llm/tools";
import { ServiceRegistry } from "@miyoria/runtime/kernel";
import {
  ActionSinkKey,
  type ActivityManager,
  ActivityManagerKey,
  type ActivityRequest,
  type ActivityTransition,
  type DirectiveEffect,
  type DirectiveGoal,
  type DirectiveScope,
  type HerActivity,
  type JsonValue,
  type Principal,
  Principals,
  toTimestamp,
} from "@miyoria/types";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { DirectiveService, directiveTools } from "../src/index.js";
import {
  BLOCKED,
  browseArgs,
  CTX,
  closeStores,
  ELSEWHERE,
  MOD,
  OWNER,
  ownerRule,
  person,
  self,
  toolContext,
  VIEWER,
  type World,
  world,
} from "./helpers.js";

afterEach(closeStores);

const NO_WIKIPEDIA = { text: "不要逛 Wikipedia", activity: "wikipedia" };

const ask = (w: World, capability: string, principal: Principal, args: JsonValue = {}) =>
  w.registry.invoke({ principal, capability, args, why: null, turn: null });

describe("the gate", () => {
  it("a deny binds everyone, the owner's own commands and the panel included", async () => {
    const w = await world();
    await ownerRule(w, NO_WIKIPEDIA);
    for (const principal of [
      self(),
      Principals.user(VIEWER, CTX),
      Principals.director(CTX),
      Principals.command(MOD, CTX, true),
      Principals.command(OWNER, CTX, true),
      Principals.panel("api", CTX),
    ]) {
      const outcome = await ask(w, "browse.start", principal);
      expect(outcome).toMatchObject({ status: "denied", decision: { stage: "directive" } });
    }
    expect(w.ran).toEqual([]);
  });

  it("the audit log says which rule stopped it", async () => {
    const w = await world();
    await ownerRule(w, NO_WIKIPEDIA);
    await ask(w, "browse.start", self());
    const [entry] = await w.store.audit.recent(1, "self");
    expect(entry).toMatchObject({ action: "gate.browse.start", ok: false });
    expect(JSON.stringify(entry?.detail)).toContain("不要逛 Wikipedia");
  });

  it("a rule on what she does catches the default target, and leaves the others alone", async () => {
    const w = await world();
    await ownerRule(w, NO_WIKIPEDIA);
    // `site` left out means Wikipedia: the capability's own mapping says so.
    expect((await ask(w, "browse.start", self())).status).toBe("denied");
    expect((await ask(w, "browse.start", self(), { site: "WikiPedia" })).status).toBe("denied");
    expect((await ask(w, "browse.start", self(), { site: "news" })).status).toBe("done");
  });

  it("the words of a rule survive spelling tricks", async () => {
    const w = await world();
    await ownerRule(w, NO_WIKIPEDIA);
    for (const site of ["Ｗｉｋｉｐｅｄｉａ", "wiki pedia", "wiki\u200bpedia", "WIKI-PEDIA"]) {
      expect((await ask(w, "browse.start", self(), { site })).status, site).toBe("denied");
    }
  });

  it("stopping what a rule forbids is always open, unless the rule names the stop", async () => {
    const w = await world();
    await ownerRule(w, NO_WIKIPEDIA);
    await ownerRule(w, { text: "什麼都不要做", capability: "*" });
    expect((await ask(w, "browse.stop", self())).status).toBe("done");
    expect((await ask(w, "browse.note", self(), { text: "x" })).status).toBe("denied");
    await ownerRule(w, { text: "不准停下來", capability: "browse.stop" });
    expect((await ask(w, "browse.stop", self())).status).toBe("denied");
  });

  it("a rule made while a run waits in its lane still stops it", async () => {
    const w = await world();
    let ticket = "";
    w.services.provide("scheduler", ActionSinkKey, {
      submit: async (action: { payload: { ticket: string } }) => {
        ticket = action.payload.ticket;
      },
    } as never);
    const running = w.registry.invoke(
      {
        principal: self(),
        capability: "browse.start",
        args: {},
        why: null,
        turn: null,
      },
      { priority: "direct", lane: "browse" },
    );
    await until(() => ticket !== "");
    await ownerRule(w, NO_WIKIPEDIA);
    await expect(w.registry.run(ticket, new AbortController().signal)).rejects.toThrow(
      "不要逛 Wikipedia",
    );
    expect((await running).status).toBe("failed");
    expect(w.ran).toEqual([]);
  });

  it("require_approval goes to the owners; without one to ask it does not happen", async () => {
    const w = await world();
    await ownerRule(w, { text: "開台要先問過", capability: "stream.start" }, "require_approval");
    const outcome = await ask(w, "stream.start", self());
    expect(outcome).toMatchObject({ status: "denied", decision: { stage: "escalation" } });
    expect(w.ran).toEqual([]);
  });

  it("the owner asking is the approval; a moderator asking is not", async () => {
    const w = await world();
    await ownerRule(w, { text: "開台要先問過", capability: "stream.start" }, "require_approval");
    expect((await ask(w, "stream.start", Principals.command(MOD, CTX))).status).toBe("denied");
    expect((await ask(w, "stream.start", Principals.user(OWNER, CTX))).status).toBe("done");
    expect((await ask(w, "stream.start", Principals.panel("api", CTX))).status).toBe("done");
    expect((await ask(w, "stream.start", Principals.panel("discord:2", CTX))).status).toBe(
      "denied",
    );
  });

  it("prefer and avoid are said to her and stop nothing", async () => {
    const w = await world();
    await ownerRule(w, { text: "少開台", capability: "stream.start" }, "avoid");
    await ownerRule(w, { text: "多唱老歌", activity: "oldies" }, "prefer");
    expect((await ask(w, "stream.start", self())).status).toBe("done");
    expect(w.rules.inject(CTX).join("\n")).toMatch(/盡量不要:少開台[\s\S]*偏好:多唱老歌/);
  });

  it("a rule for one channel binds there, and an action nobody can place", async () => {
    const w = await world();
    await w.rules.add({
      by: person(OWNER),
      text: "這裡不要開台",
      effect: "deny",
      scope: { capability: "stream.start", context: CTX },
      minutes: null,
      source_event: "msg:m1",
    });
    expect((await ask(w, "stream.start", Principals.self(ELSEWHERE))).status).toBe("done");
    expect((await ask(w, "stream.start", Principals.self(CTX))).status).toBe("denied");
    expect((await ask(w, "stream.start", Principals.self(null))).status).toBe("denied");
    expect(w.rules.inject(ELSEWHERE)).toEqual([]);
  });
});

describe("the tool list", () => {
  const SPECS = [
    { name: "browse_start" },
    { name: "browse_stop" },
    { name: "browse_note" },
    { name: "stream_start" },
    { name: "memory_note" },
    { name: "directive_add" },
    { name: "directive_remove" },
  ];

  it("loses what a rule forbids and keeps what ends it", async () => {
    const w = await world();
    await ownerRule(w, NO_WIKIPEDIA);
    await ownerRule(w, { text: "不要開台", capability: "stream.*" });
    expect(w.rules.filterTools(SPECS, CTX).map((t) => t.name)).toEqual([
      "browse_stop",
      "browse_note",
      "memory_note",
      "directive_add",
      "directive_remove",
    ]);
  });

  it("a rule can name a tool that is no capability", async () => {
    const w = await world();
    w.services.get(ToolRegistryKey)?.register({
      spec: { name: "memory_note", description: "", parameters: { type: "object" } },
      call: async () => "",
    });
    await ownerRule(w, { text: "不要記筆記", capability: "memory_note" });
    expect(w.rules.filterTools([{ name: "memory_note" }], CTX)).toEqual([]);
  });

  it("a deny on everything still leaves the way to lift it", async () => {
    const w = await world();
    await ownerRule(w, { text: "全部不要動", capability: "*" });
    const left = w.rules.filterTools(SPECS, CTX).map((t) => t.name);
    expect(left).toContain("directive_remove");
    expect(left).toContain("browse_stop");
    expect(left).not.toContain("browse_start");
  });

  it("a rule for another channel, or one that only asks first, removes nothing", async () => {
    const w = await world();
    await ownerRule(w, { text: "開台要先問", capability: "stream.start" }, "require_approval");
    await w.rules.add({
      by: person(OWNER),
      text: "那裡不要逛網站",
      effect: "deny",
      scope: { capability: "browse.start", context: ELSEWHERE },
      minutes: null,
      source_event: "msg:m1",
    });
    const names = w.rules.filterTools(SPECS, CTX).map((t) => t.name);
    expect(names).toContain("stream_start");
    expect(names).toContain("browse_start");
  });
});

describe("the system block", () => {
  it("is every rule in force, strongest first, with no search involved", async () => {
    const w = await world();
    await w.rules.add({
      by: person(MOD),
      text: "一小時不要開台",
      effect: "deny",
      scope: { capability: "stream.start" },
      minutes: 60,
      source_event: "command:x",
    });
    await ownerRule(w, NO_WIKIPEDIA);
    const lines = w.rules.inject(CTX);
    expect(lines[0]).toContain("禁止:不要逛 Wikipedia(主人,直到解除)");
    expect(lines[1]).toContain("禁止:一小時不要開台(管理員,到 ");
  });
});

describe("an unclear statement", () => {
  const tool = (w: World) => (directiveTools(() => w.rules) as [Tool, Tool])[0];
  const owner = () => toolContext(Principals.user(OWNER, CTX));

  it("that names nothing to forbid becomes a question, not a rule", async () => {
    const w = await world();
    const said = await tool(w).call(owner(), { text: "不要這樣", effect: "deny" });
    expect(said).toContain("先問對方");
    expect(said).toContain("哪個動作");
    expect(await w.rules.list()).toEqual([]);
  });

  it("she can hand the question back herself", async () => {
    const w = await world();
    const said = await tool(w).call(owner(), {
      text: "少逛一點",
      effect: "deny",
      activity: "wikipedia",
      question: "是今天不要逛,還是以後都少逛?",
    });
    expect(said).toContain("是今天不要逛,還是以後都少逛?");
    expect(await w.rules.list()).toEqual([]);
  });

  it("hedged words do not make a deny", async () => {
    const w = await world();
    const said = await tool(w).call(owner(), {
      text: "今天可能不要逛 Wikipedia",
      effect: "deny",
      activity: "wikipedia",
    });
    expect(said).toContain("先問對方");
    expect(await w.rules.list()).toEqual([]);
  });

  it("an effect she did not understand, or an action that does not exist, is asked about", async () => {
    const w = await world();
    expect(await tool(w).call(owner(), { text: "不要逛", effect: "ban" })).toContain("先問對方");
    expect(
      await tool(w).call(owner(), { text: "不要飛", effect: "deny", capability: "fly.start" }),
    ).toContain("fly.start");
    expect(await w.rules.list()).toEqual([]);
  });

  it("a moderator who gives no time is asked for one: there are no open-ended ones", async () => {
    const w = await world();
    const change = await w.rules.add({
      by: person(MOD),
      text: "不要開台",
      effect: "deny",
      scope: { capability: "stream.start" },
      minutes: null,
      source_event: "command:x",
    });
    expect(change).toMatchObject({ status: "question" });
    expect(await w.rules.list()).toEqual([]);
  });

  it("「可以了」 with two rules it could mean asks which one", async () => {
    const w = await world();
    await ownerRule(w, { text: "不要逛 Wikipedia", activity: "wikipedia" });
    await ownerRule(w, { text: "逛 Wikipedia 的時候不要開台", capability: "stream.start" });
    const change = await w.rules.remove({
      by: person(OWNER),
      match: "wikipedia",
      source_event: "msg:m2",
    });
    expect(change).toMatchObject({ status: "question" });
    expect(await w.rules.list()).toHaveLength(2);
    expect(
      await w.rules.remove({ by: person(OWNER), match: "天氣", source_event: "msg:m2" }),
    ).toMatchObject({ status: "refused", reason: "not_found" });
    expect(await w.rules.remove({ by: person(OWNER), source_event: "msg:m2" })).toMatchObject({
      status: "question",
    });
  });
});

describe("authority", () => {
  const wish = (who = OWNER) => ({
    by: person(who),
    text: "多聊音樂",
    effect: "prefer" as const,
    scope: {},
    minutes: null,
    source_event: "msg:m1",
  });

  it("comes from the account: blocked people get nothing", async () => {
    const w = await world();
    expect(await w.rules.add(wish(BLOCKED))).toMatchObject({
      status: "refused",
      reason: "authority",
    });
  });

  it("with nobody to ask who an account is, nobody is anyone", async () => {
    const w = await world();
    const blind = new DirectiveService({
      services: new ServiceRegistry(),
      store: w.flaky,
      profile: "miyoria",
    });
    expect(await blind.add(wish(OWNER))).toMatchObject({ status: "refused", reason: "authority" });
  });

  it("a moderator's rule holds against the owner's own command until someone removes it", async () => {
    const w = await world();
    await w.rules.add({
      by: person(MOD),
      text: "現在不要開台",
      effect: "deny",
      scope: { capability: "stream.start" },
      minutes: 30,
      source_event: "command:x",
    });
    expect((await ask(w, "stream.start", Principals.command(OWNER, CTX))).status).toBe("denied");
    const [rule] = await w.rules.list();
    await w.rules.remove({ by: person(OWNER), id: rule?.id ?? "", source_event: "msg:m1" });
    expect((await ask(w, "stream.start", Principals.command(OWNER, CTX))).status).toBe("done");
  });

  it("the bearer token of the panel has every right, and is told apart from a person", async () => {
    const w = await world();
    const change = await w.rules.add({
      by: { type: "console", actor: "api" },
      text: "不要開台",
      effect: "deny",
      scope: { capability: "stream.start" },
      minutes: null,
      source_event: "panel:api",
    });
    expect(change).toMatchObject({
      status: "added",
      directive: { authority: "owner", issuer: { platform: "panel", id: "api" } },
    });
  });
});

describe("a capability that cannot say what it is about", () => {
  it("is refused on the action path, and only guessed at for the tool list", async () => {
    const w = await world();
    w.registry.register(
      defineCapability({
        name: "message.dm",
        summary: "私訊",
        risk: "low",
        args: z.object({ to: z.string() }),
        permission: null,
        tool: { name: "message_dm", description: "私訊", properties: {} },
        target: (args) => ({ platform: "discord", id: args.to.trim() }),
        execute: async () => "ok",
      }),
    );
    await ownerRule(w, { text: "不要開台", capability: "stream.*" });
    const broken = await w.rules.check({
      capability: "message.dm",
      args: {},
      principal: self(),
    });
    expect(broken).toMatchObject({ outcome: "deny", directive: null });
    expect(w.rules.filterTools([{ name: "message_dm" }], CTX)).toHaveLength(1);
  });
});

describe("arguments the rules read", () => {
  it("what she says about an action is not the action", async () => {
    const w = await world();
    await ownerRule(w, { text: "不要查天氣", activity: "weather" });
    const allowed = await w.rules.check({
      capability: "browse.act",
      args: browseArgs({
        call: { action: "search", args: { query: "news" } },
        why: "不是 weather",
      }),
      principal: self(),
    });
    expect(allowed).toEqual({ outcome: "allow" });
  });
});

/** Waits for `done` over a few turns of the event loop. */
async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !done(); i++) await new Promise((r) => setTimeout(r, 1));
  expect(done()).toBe(true);
}

describe("a rule takes effect (§9)", () => {
  const rule = (w: World, scope: DirectiveScope, effect: DirectiveEffect = "deny") =>
    w.rules.add({
      by: person(OWNER),
      text: "不要做這件事",
      effect,
      scope,
      minutes: null,
      source_event: "msg:m1",
    });

  /** Her body, as far as a rule reads it and asks it to stop. */
  function body(w: World, activity: HerActivity) {
    const stops: ActivityRequest[] = [];
    w.services.provide("test", ActivityManagerKey, {
      snapshot: () => ({ activity }),
      request: async ({ request }: ActivityTransition) => {
        stops.push(request);
        return { status: "started", task: "t", resource: "activity" };
      },
    } as unknown as ActivityManager);
    return stops;
  }
  const doing = (target: string, type: "browse" | "singing" = "browse"): HerActivity => ({
    type,
    target,
    phase: "running",
    task: null,
    failure: null,
    since: toTimestamp(0),
  });

  /** The singer's stop, and what it was asked. */
  function singer(w: World): unknown[] {
    const ran: unknown[] = [];
    w.registry.register(
      defineCapability({
        name: "sing.stop",
        summary: "stop",
        risk: "low",
        args: z.looseObject({}),
        permission: null,
        async execute(args) {
          ran.push(args);
          return "ok";
        },
      }),
    );
    return ran;
  }

  it.each<[string, DirectiveScope]>([
    ["the site by name", { activity: "wikipedia" }],
    ["another spelling of it", { activity: "Wiki Pedia" }],
  ])("%s stops it", async (_name, scope) => {
    const w = await world();
    const stops = body(w, doing("wikipedia"));
    const change = await rule(w, scope);
    expect(stops).toEqual([{ type: "stop", activity: "browse" }]);
    expect(change.status === "added" ? change.note : null).toContain("wikipedia");
  });

  it.each<[string, DirectiveScope, HerActivity]>([
    ["another site", { activity: "news" }, doing("wikipedia")],
    ["everything", { capability: "*" }, doing("wikipedia")],
    ["another capability", { capability: "stream.*" }, doing("wikipedia")],
    ["one channel", { activity: "wikipedia", context: CTX }, doing("wikipedia")],
    ["one person", { activity: "wikipedia", person: "owen" }, doing("wikipedia")],
    ["nothing running", { activity: "wikipedia" }, { type: "idle", since: toTimestamp(0) }],
  ])("%s leaves it running", async (_name, scope, activity) => {
    const w = await world();
    const stops = body(w, activity);
    await rule(w, scope);
    expect(stops).toEqual([]);
  });

  it("only a `deny` does", async () => {
    const w = await world();
    const stops = body(w, doing("wikipedia"));
    await rule(w, { activity: "wikipedia" }, "avoid");
    await rule(w, { activity: "wikipedia" }, "require_approval");
    expect(stops).toEqual([]);
  });

  it.each<[string, DirectiveScope]>([
    ["the family of capabilities", { capability: "sing.*" }],
    ["the song by name", { activity: "song-1" }],
    ["both at once", { capability: "sing.*", activity: "Song 1" }],
  ])("a song is stopped by the singer: %s", async (_name, scope) => {
    const w = await world();
    const ran = singer(w);
    const stops = body(w, doing("song-1", "singing"));
    await rule(w, scope);
    expect(stops).toEqual([]);
    expect(ran).toEqual([{ all: false }]);
  });

  it("a rule on stopping itself leaves the song running", async () => {
    const w = await world();
    const ran = singer(w);
    body(w, doing("song-1", "singing"));
    await rule(w, { capability: "sing.stop" });
    expect(ran).toEqual([]);
  });

  it("a rule that cannot stop it is still a rule, and says so", async () => {
    const w = await world();
    body(w, doing("wikipedia"));
    const manager = w.services.require(ActivityManagerKey);
    manager.request = async () => ({
      status: "refused",
      resource: "activity",
      code: "internal",
      detail: "壞了",
    });
    const change = await rule(w, { activity: "wikipedia" });
    expect(change.status).toBe("added");
    expect(change.status === "added" ? change.note : null).toContain("壞了");
  });
});

describe("her goals (§9)", () => {
  const goal = (what: string, over: Partial<DirectiveGoal> = {}): DirectiveGoal => ({
    what,
    why: "",
    steps: [],
    person: null,
    context: null,
    ...over,
  });

  it("a deny reads the words of a goal", async () => {
    const w = await world();
    await ownerRule(w, { text: "不要逛", capability: "browse.start", activity: "wikipedia" });
    expect(w.rules.forbids(goal("今晚逛 Wikipedia"))?.scope.activity).toBe("wikipedia");
    expect(w.rules.forbids(goal("開台", { steps: ["開台", "逛 WIKIPEDIA"] }))).not.toBeNull();
    expect(w.rules.forbids(goal("唱歌"))).toBeNull();
  });

  it("only what the rule names: a capability alone, or a softer rule, leaves goals alone", async () => {
    const w = await world();
    await ownerRule(w, { text: "不要逛網站", capability: "browse.*" });
    await ownerRule(w, { text: "少逛", activity: "wikipedia" }, "avoid");
    expect(w.rules.forbids(goal("逛 Wikipedia"))).toBeNull();
  });

  it("a rule about a person covers goals about them", async () => {
    const w = await world();
    await w.rules.add({
      by: person(OWNER),
      text: "不要找 Owen",
      effect: "deny",
      scope: { person: "owen" },
      minutes: null,
      source_event: "msg:m1",
    });
    expect(w.rules.forbids(goal("問他報告", { person: "Owen" }))).not.toBeNull();
    expect(w.rules.forbids(goal("問她報告", { person: "Amy" }))).toBeNull();
  });
});
