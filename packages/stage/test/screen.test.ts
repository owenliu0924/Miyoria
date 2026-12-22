// Paid screen messages: `economy.screen` becomes a `screen` message for the overlay, which the hub
// passes on as it is (the overlay queues them).

import {
  type AnyEventDefinition,
  type Envelope,
  type EventPayload,
  Events,
  eventEnvelope,
  type PublishMetaArgs,
} from "@miyoria/types";
import { describe, expect, it } from "vitest";
import { Forwarder, OverlayHub, parseCoreMessage } from "../src/index.js";

/** An event as the bus delivers it. */
const ev = <D extends AnyEventDefinition>(
  def: D,
  data: EventPayload<D>,
  ...meta: PublishMetaArgs<D>
): Envelope => eventEnvelope("test", def, data, ...meta);

describe("screen messages", () => {
  it("round-trips and is bounded", () => {
    const msg = { type: "screen", name: "Owen", text: "加油" };
    expect(parseCoreMessage(msg)).toStrictEqual(msg);
    for (const bad of [
      { ...msg, name: "x".repeat(33) },
      { ...msg, text: "x".repeat(201) },
    ]) {
      expect(() => parseCoreMessage(bad), JSON.stringify(bad)).toThrow();
    }
  });

  it("the forwarder turns economy.screen into screen, one per event, and drops junk", () => {
    const f = new Forwarder(false);
    const msg = { name: " Owen ", text: " 加油 " };
    const once = [{ type: "screen", name: "Owen", text: "加油" }];
    expect(f.onEvent(ev(Events.EconomyScreen, msg as never))).toStrictEqual(once);
    // Two in a row stay two (unlike gifts, nothing is merged).
    expect(f.onEvent(ev(Events.EconomyScreen, msg as never))).toStrictEqual(once);
    for (const bad of [{ ...msg, name: "" }, { ...msg, text: " " }, "nope"]) {
      expect(f.onEvent(ev(Events.EconomyScreen, bad as never)), JSON.stringify(bad)).toEqual([]);
    }
  });

  it("carries what it cost, and leaves out a price that is none", () => {
    const f = new Forwarder(false);
    const msg = { name: "Owen", text: "加油", price: 30 };
    expect(f.onEvent(ev(Events.EconomyScreen, msg))).toStrictEqual([{ type: "screen", ...msg }]);
    expect(f.onEvent(ev(Events.EconomyScreen, { ...msg, price: 0 }))).toStrictEqual([
      { type: "screen", name: "Owen", text: "加油" },
    ]);
  });

  it("the hub sends the card to every client and keeps none for a late one", () => {
    const hub = new OverlayHub();
    const seen: unknown[] = [];
    hub.listen((t) => seen.push(JSON.parse(t)));
    hub.screen({ type: "screen", name: "Owen", text: "加油" });
    expect(seen).toEqual([{ type: "screen", name: "Owen", text: "加油" }]);
    expect(hub.initial().some((t) => t.includes('"screen"'))).toBe(false);
  });
});

describe("the chat", () => {
  const line = { id: "m1", name: "Mia", text: "嗨", via: "voice" } as const;

  it("is forwarded line by line, and so is the line she is answering, or none", () => {
    const f = new Forwarder(false);
    expect(f.onEvent(ev(Events.LiveChat, line))).toStrictEqual([{ type: "chat", ...line }]);
    for (const id of ["m1", null]) {
      const [msg] = f.onEvent(ev(Events.LiveChatFocus, { id }));
      expect(msg).toStrictEqual({ type: "chat_focus", line: id });
      // A null survives the link: it takes the mark off.
      expect(parseCoreMessage(msg)).toStrictEqual({ type: "chat_focus", line: id });
    }
  });

  it("her game's numbers go out, and a page that loads late gets the latest until she stops", () => {
    const play = {
      title: "A - B [C]",
      phase: "playing",
      stars: 5.8,
      elapsed_ms: 1000,
      duration_ms: null,
      accuracy: null,
      combo: 3,
      max_combo: 3,
      miss: 0,
    } as const;
    const f = new Forwarder(false);
    const [msg] = f.onEvent(ev(Events.GameStatus, { game: "osu", play }));
    // The nulls inside survive the link.
    expect(parseCoreMessage(msg)).toStrictEqual({ type: "game", play });
    const hub = new OverlayHub();
    hub.game(play);
    expect(hub.initial().map((t) => JSON.parse(t))).toEqual([{ type: "game", play }]);
    hub.clearActivity();
    expect(hub.initial()).toEqual([]);
  });

  it("a page that loads late gets the last lines, not the mark", () => {
    const hub = new OverlayHub();
    for (let i = 0; i < 20; i++) hub.chat({ type: "chat", ...line, id: `m${i}` });
    hub.chatFocus("m19");
    const kept = hub.initial().map((t) => JSON.parse(t) as { type: string; id?: string });
    const chat = kept.filter((m) => m.type === "chat");
    expect(chat).toHaveLength(8);
    expect(chat.at(-1)?.id).toBe("m19");
    expect(kept.some((m) => m.type === "chat_focus")).toBe(false);
  });
});
