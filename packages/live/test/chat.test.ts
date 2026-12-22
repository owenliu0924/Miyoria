// The stream's chat: whose words may be on the picture, what is taken out of them, and which line
// is marked while she answers.
import { type ContextKey, Events, eventEnvelope } from "@miyoria/types";
import { describe, expect, it } from "vitest";
import { chatText, LiveChatLines } from "../src/chat.js";

const OPEN: ContextKey = { platform: "discord", scope: "g", channel: "100", kind: "channel" };
const ROOM: ContextKey = { ...OPEN, channel: "200", kind: "voice" };
const CLOSED: ContextKey = { ...OPEN, channel: "300" };
const DM: ContextKey = { platform: "discord", scope: null, channel: "100", kind: "dm" };

const lines = (o: Partial<ConstructorParameters<typeof LiveChatLines>[0]> = {}) =>
  new LiveChatLines({ channels: ["100", "200"], voice: true, moderate: () => true, ...o });

const message = (text: string, more: object = {}, context = OPEN, id = "m1") =>
  eventEnvelope("test", Events.PlatformMessageCreated, {
    id: { context, id },
    author: { account: { platform: "discord", id: "9" }, display_name: "Mia", is_bot: false },
    text,
    ...more,
  } as never);
const utterance = (text: string, context = ROOM) =>
  eventEnvelope("test", Events.VoiceUtteranceEvent, {
    id: "u1",
    context,
    speaker: { account: { platform: "discord", id: "9" }, display_name: "Mia", is_bot: false },
    text,
  } as never);
const focus = (turn: string, phase: string, ids: string[], context = OPEN) =>
  eventEnvelope("test", Events.AgentTurnFocus, {
    turn,
    phase,
    focus: ids.map((id) => ({ context, id })),
  } as never);

describe("LiveChatLines", () => {
  it("shows text and voice of listed channels with the sender's name", () => {
    const chat = lines();
    expect(chat.onEvent(message("晚安"))).toEqual({
      kind: "line",
      line: { id: "m1", name: "Mia", text: "晚安", via: "text" },
    });
    expect(chat.onEvent(utterance("可以點歌嗎"))).toEqual({
      kind: "line",
      line: { id: "u1", name: "Mia", text: "可以點歌嗎", via: "voice" },
    });
    expect(lines({ voice: false }).onEvent(utterance("可以點歌嗎"))).toBeNull();
  });

  it("shows nothing of other channels, DMs, bots, herself and cards", () => {
    const chat = lines();
    const bot = {
      author: { account: { platform: "discord", id: "8" }, display_name: "B", is_bot: true },
    };
    for (const event of [
      message("嗨", {}, CLOSED),
      message("嗨", {}, DM),
      message("嗨", bot),
      message("嗨", { self: true }),
      message("嗨", { card: true }),
      message("https://example.com"),
    ]) {
      expect(chat.onEvent(event)).toBeNull();
    }
  });

  it("holds a line back when moderation refuses it or cannot be asked", () => {
    expect(lines({ moderate: (t) => t !== "壞話" }).onEvent(message("壞話"))).toBeNull();
    expect(lines({ moderate: (t) => t !== "Mia" }).onEvent(message("嗨"))).toBeNull();
    expect(lines({ moderate: () => null }).onEvent(message("嗨"))).toBeNull();
  });

  it("marks the line she answers until that turn is done", () => {
    const chat = lines();
    chat.onEvent(message("一", {}, OPEN, "a"));
    chat.onEvent(message("二", {}, OPEN, "b"));
    expect(chat.onEvent(focus("t", "debounce", ["a"]))).toBeNull();
    expect(chat.onEvent(focus("t", "generating", ["a", "b"]))).toEqual({
      kind: "focus",
      focus: { id: "b" },
    });
    expect(chat.onEvent(focus("t", "speaking", ["a", "b"]))).toBeNull();
    expect(chat.onEvent(focus("other", "done", []))).toBeNull();
    expect(chat.onEvent(focus("t", "done", ["a", "b"]))).toEqual({
      kind: "focus",
      focus: { id: null },
    });
    // A line that was never shown is not named.
    expect(chat.onEvent(focus("t2", "generating", ["hidden"]))).toBeNull();
    expect(chat.onEvent(focus("t2", "generating", ["a"], DM))).toBeNull();
  });
});

it("chatText takes out links, mentions, ids and spoilers", () => {
  expect(chatText("看 https://a.b/c <@123> <:cat:456> ||兇手是他|| 1234567890123456789 好")).toBe(
    "看 … 好",
  );
});
