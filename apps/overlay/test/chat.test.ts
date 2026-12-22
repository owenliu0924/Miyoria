import { describe, expect, it } from "vitest";
import { ChatLog, hueOf, initialOf, MAX_CHAT_ITEMS } from "../src/chat.js";
import { parseMessage } from "../src/feed.js";

const say = (log: ChatLog, id: string, text = "嗨", via: "text" | "voice" = "text") =>
  log.receive({ type: "chat", id, name: "Mia", text, via });

describe("the chat's feed messages", () => {
  it("parses a line, its focus and a paid message's price", () => {
    const line = { type: "chat", id: "m1", name: "Mia", text: "嗨", via: "voice" };
    expect(parseMessage(JSON.stringify(line))).toEqual(line);
    expect(parseMessage(JSON.stringify({ ...line, name: " " }))).toBeNull();
    expect(parseMessage('{"type":"chat_focus","id":"m1"}')).toEqual({ type: "chat_focus", id: "m1" });
    expect(parseMessage('{"type":"chat_focus","id":null}')).toEqual({ type: "chat_focus", id: null });
    const paid = { type: "screen", name: "Mia", text: "加油", price: 30 };
    expect(parseMessage(JSON.stringify(paid))).toEqual(paid);
    expect(parseMessage(JSON.stringify({ ...paid, price: -1 }))).not.toHaveProperty("price");
  });
});

describe("ChatLog", () => {
  it("keeps the newest lines, and a line sent again is not doubled", () => {
    const log = new ChatLog();
    for (let i = 0; i < MAX_CHAT_ITEMS + 3; i++) say(log, `m${i}`);
    expect(log.items).toHaveLength(MAX_CHAT_ITEMS);
    expect(log.items[0]).toMatchObject({ id: "m3" });
    expect(say(log, "m5")).toBe(false);
    expect(log.items).toHaveLength(MAX_CHAT_ITEMS);
  });

  it("marks the line she is answering, one at a time", () => {
    const log = new ChatLog();
    say(log, "a");
    say(log, "b");
    const answering = () => log.items.map((i) => i.answering);
    log.receive({ type: "chat_focus", id: "a" });
    expect(answering()).toEqual([true, false]);
    log.receive({ type: "chat_focus", id: "b" });
    expect(answering()).toEqual([false, true]);
    log.receive({ type: "chat_focus", id: null });
    expect(answering()).toEqual([false, false]);
    expect(log.receive({ type: "chat_focus", id: "gone" })).toBe(false);
  });

  it("updates one gift line until it ends, then starts another", () => {
    const log = new ChatLog();
    log.receive({ type: "gift", text: "Kai 餵了她 白飯 ×1" });
    say(log, "a");
    log.receive({ type: "gift", text: "Kai 餵了她 白飯 ×3" });
    expect(log.items.map((i) => i.text)).toEqual(["Kai 餵了她 白飯 ×3", "嗨"]);
    log.receive({ type: "gift", text: null });
    log.receive({ type: "gift", text: "Mia 餵了她 布丁 ×1" });
    expect(log.items).toHaveLength(3);
  });

  it("keeps a paid message with its price", () => {
    const log = new ChatLog();
    log.receive({ type: "screen", name: "Mia", text: "加油", price: 30 });
    log.receive({ type: "screen", name: "Mia", text: "加油" });
    expect(log.items).toMatchObject([{ kind: "paid", price: 30 }, { kind: "paid", price: null }]);
  });
});

it("gives a name one letter and one colour", () => {
  expect(initialOf(" mia")).toBe("M");
  expect(initialOf("𠮷野")).toBe("𠮷");
  expect(hueOf("Mia")).toBe(hueOf("Mia"));
  expect(hueOf("Mia")).toBeLessThan(360);
});
