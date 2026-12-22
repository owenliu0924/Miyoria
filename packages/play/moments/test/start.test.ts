// `startMoments` on a real supervisor: a private conversation gets her tool once she may offer its
// person one, a call goes through the gate, the offer comes when the turn is over, and an offer made
// before a restart is found in the event log.

import { type CommandReply, type ReplySink, ReplySinkKey } from "@miyoria/commands";
import { ActuatorRegistry, ActuatorRegistryKey } from "@miyoria/gate/actions";
import { ToolRegistry, ToolRegistryKey, toolSession } from "@miyoria/llm/tools";
import { type Moment, PictureCardsKey } from "@miyoria/play/cards";
import { defineManifest, type Module, Supervisor } from "@miyoria/runtime/kernel";
import { StoreKey } from "@miyoria/store";
import {
  AuthorizerKey,
  type ContextKey,
  Events,
  type IncomingMessage,
  Principals,
} from "@miyoria/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MOMENT_TOOL, startMoments } from "../src/index.js";

const ANN = { platform: "discord", id: "11" };
const DM: ContextKey = { platform: "discord", scope: null, channel: "900", kind: "dm" };
const CHANNEL: ContextKey = { platform: "discord", scope: "1", channel: "2", kind: "channel" };
const at = "2026-12-22T02:00:00.000Z";

let sup: Supervisor | null = null;
afterEach(async () => {
  await sup?.stopAll();
  sup = null;
});

async function boot(before: Moment | null = null) {
  const s = new Supervisor();
  sup = s;
  const tools = new ToolRegistry();
  const cards: CommandReply[] = [];
  const offered: unknown[] = [];
  const { services } = s;
  const publish = s.bus.publisher("test");
  services.provide(
    "app",
    ActuatorRegistryKey,
    new ActuatorRegistry({ services, tools, publish, builtins: false }),
  );
  services.provide("app", ToolRegistryKey, tools);
  services.provide("app", AuthorizerKey, { allows: () => true } as never);
  services.provide("app", ReplySinkKey, {
    platform: "discord",
    sendCard: async (context: ContextKey, reply: CommandReply) => {
      cards.push(reply);
      return { context, id: "card" };
    },
  } as unknown as ReplySink);
  services.provide("app", PictureCardsKey, {
    mayOffer: () => true,
    offerMoment: (asked: unknown) => {
      offered.push(asked);
      const moment = { id: "m1", person: "p1", place: DM, price: 60, state: "offered", copy: null };
      return { ok: true, moment: { ...moment, offered_at: at, expires_at: at } };
    },
    moment: (_person: string, id: string) => (before?.id === id ? before : null),
    image: async () => ({ bytes: new Uint8Array([1]), type: "image/png" }),
  } as never);
  const query = vi.fn(async () =>
    before === null ? [] : [{ envelope: { data: { moment: before.id, person: "p1" } } }],
  );
  services.provide("app", StoreKey, { events: { query } } as never);
  const module: Module = {
    manifest: defineManifest("moments_host", "Host", { icon: "x", category: "play" } as never),
    start: async (ctx) => {
      startMoments(ctx, {
        gallery: () => null,
        person: async () => "p1" as never,
        think: async () => ({ title: "x" }) as never,
        roomChanged: () => {},
      });
    },
    stop: async () => {},
  };
  await s.register(module, {}, true);
  await s.startAll();
  const said = (context: ContextKey) =>
    publish(Events.PlatformMessageCreated, {
      id: { context, id: "in" },
      author: { account: ANN, display_name: "Ann", is_bot: false },
      text: "嗨",
      attachments: [],
      at,
    } as unknown as IncomingMessage as never);
  return { tools, cards, offered, publish, said, query };
}

describe("startMoments", () => {
  it("gives the tool to a private conversation only, and offers once her turn is over", async () => {
    const { tools, cards, offered, publish, said } = await boot();
    said(CHANNEL);
    said(DM);
    await vi.waitFor(() => expect(tools.loaded.loaded(toolSession(DM))).toEqual([MOMENT_TOOL]));
    expect(tools.loaded.loaded(toolSession(CHANNEL))).toEqual([]);

    const result = await tools.get(MOMENT_TOOL)?.call(
      {
        turn: "t1",
        context: DM,
        account: ANN,
        principal: Principals.user(ANN, DM),
        message: { context: DM, id: "in" },
        priority: "direct",
        signal: new AbortController().signal,
      } as never,
      { scene: "切蛋糕", why: "想留下來" },
    );
    expect(JSON.stringify(result)).toContain("記下了");
    expect(offered).toHaveLength(0);
    publish(Events.AgentTurnCompleted, { turn: "t1", context: DM, text: "好啦" } as never);
    await vi.waitFor(() => expect(cards).toHaveLength(1));
    expect(offered).toMatchObject([{ person: "p1", place: DM }]);
  });

  it("finds an offer from before a restart that is still being drawn", async () => {
    const copy = { picture: null } as unknown as NonNullable<Moment["copy"]>;
    const before = {
      id: "m0",
      person: "p1",
      place: DM,
      state: "bought",
      copy,
    } as unknown as Moment;
    const { cards, query } = await boot(before);
    await vi.waitFor(() => expect(query).toHaveBeenCalled(), { timeout: 8_000 });
    copy.picture = { id: "pic", title: "一人一半" } as never;
    await vi.waitFor(() => expect(cards).toHaveLength(1), { timeout: 8_000 });
    expect(JSON.stringify(cards[0])).toContain("一人一半");
  }, 20_000);
});
