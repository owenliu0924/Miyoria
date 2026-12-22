// Module `osu` on a real supervisor: her tools reach test mode, and a play asks for the mic and
// goes out as `game.status`.

import { ActuatorRegistry, ActuatorRegistryKey } from "@miyoria/gate/actions";
import { ToolRegistry } from "@miyoria/llm/tools";
import { Supervisor } from "@miyoria/runtime/kernel";
import {
  ActivityManagerKey,
  AuthorizerKey,
  type ContextKey,
  type EventLog,
  EventLogKey,
  type Observation,
  Principals,
} from "@miyoria/types";
import { afterEach, describe, expect, it } from "vitest";
import { OsuModule } from "../src/index.js";

const CTX: ContextKey = { platform: "discord", scope: "g1", channel: "v1", kind: "voice" };
const MIA = { platform: "discord", id: "1" };

let sup: Supervisor | null = null;
afterEach(async () => {
  await sup?.stopAll();
  sup = null;
});

async function boot(presence: object, activity: object = { type: "idle" }) {
  const s = new Supervisor();
  sup = s;
  const tools = new ToolRegistry();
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
  const seen: Observation[] = [];
  s.services.provide("app", EventLogKey, {
    observe: (o: Observation) => void seen.push(o),
  } as unknown as EventLog);
  s.services.provide("app", ActivityManagerKey, {
    snapshot: () => ({ presence, activity, broadcast: { type: "off" } }),
  } as never);
  s.services.provide("app", AuthorizerKey, { allows: () => true } as never);
  const queued: number[] = [];
  const json = (data: unknown) => new Response(JSON.stringify(data));
  const fetcher = (async (input: URL, init?: RequestInit) => {
    const { pathname } = new URL(input);
    if (pathname === "/api/state") {
      const id = queued[0];
      const now =
        id === undefined ? null : { id, path: `/m/${id}.osu`, title: "x", phase: "playing" };
      return json({ paused: false, now, queue: [], last: null });
    }
    if (pathname === "/api/set") {
      const diffs = [{ id: 34, version: "Hard", stars: 5, length: 90 }];
      return json({ set_id: 12, artist: "A", title: "B", chosen: 34, diffs });
    }
    if (pathname === "/api/queue") {
      queued.push(...(JSON.parse(String(init?.body)) as { beatmaps: number[] }).beatmaps);
    }
    return json({ ok: true });
  }) as unknown as typeof fetch;
  await s.register(new OsuModule({ fetch: fetcher }), {}, true);
  await s.startAll();
  const call = (name: string, args: object) =>
    tools.get(name)?.call(
      {
        turn: "t1",
        context: CTX,
        account: MIA,
        principal: Principals.user(MIA, CTX),
        message: { context: CTX, id: "m1" },
        priority: "direct",
        signal: new AbortController().signal,
      } as never,
      args as never,
    );
  return { call, seen, queued };
}

const text = (answer: unknown) => JSON.stringify(answer);

describe("module osu", () => {
  it("plays a map someone asked for, and the start asks for the mic", async () => {
    const r = await boot({ type: "in", platform: "discord", guild: "g1", channel: "v1" });
    const answer = text(await r.call("osu_play", { map: "34", by: "Mia" }));
    expect(answer).toContain("A - B [Hard]");
    await expect.poll(() => r.seen.length, { timeout: 5_000 }).toBeGreaterThan(0);
    expect(r.seen[0]).toMatchObject({ source: "play.osu", salience: "notable", silent: false });
    expect(r.seen[0]?.summary).toContain("Mia 點的");
  });

  it("does not start with nobody there to see it, nor during a song", async () => {
    const alone = await boot({ type: "none" });
    await expect(alone.call("osu_play", {})).rejects.toThrow("先進語音");
    expect(alone.queued).toEqual([]);
    await sup?.stopAll();
    const singing = await boot(
      { type: "in", platform: "discord", guild: "g1", channel: "v1" },
      { type: "singing", phase: "running", target: "x" },
    );
    await expect(singing.call("osu_play", {})).rejects.toThrow("唱完再打");
  });
});
