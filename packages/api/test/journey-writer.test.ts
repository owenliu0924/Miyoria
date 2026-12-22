// Her words on the road: only of what is stored, naming nobody, written again when something is
// wrong, and failed rather than let through.

import { LlmRouterKey } from "@miyoria/llm/llm";
import { findOf, worldProblems } from "@miyoria/play/journey";
import { describe, expect, it } from "vitest";
import { JourneyWriterService } from "../src/journey-writer.js";
import type { ApiState } from "../src/state.js";

const signal = new AbortController().signal;
const pole = findOf("pole");
if (pole === null) throw new Error("no pole");
const told = {
  facts: ["你在雪地上,離家北邊約 4 公里,停下來休息。"],
  problems: (text: string) => worldProblems(text, { found: [pole], distances: [4], things: [] }),
  signal,
};

function writer(answers: unknown[], names: { name: string }[] | null = [{ name: "小美" }]) {
  const asked: string[] = [];
  const state = {
    ctx: {},
    optional: (key: unknown) =>
      key === LlmRouterKey
        ? {
            async complete(_role: string, request: { messages: unknown }) {
              asked.push(JSON.stringify(request.messages));
              return { text: JSON.stringify(answers.shift()), tool_calls: [], usage: null };
            },
          }
        : undefined,
    publicSide: {
      names: async () => names,
      passes: (_: unknown, text: string) => !text.includes("BADWORD"),
    },
  } as unknown as ApiState;
  return { writer: new JourneyWriterService(state), asked };
}
const line = (text: string) => ({ text });

describe("her words on the road", () => {
  it("are of what she stands in front of", async () => {
    const w = writer([line("欸,木桿。\n摸了一下,好冰。")]);
    expect(await w.writer.atFind({ ...told, find: pole })).toBe("欸,木桿。 摸了一下,好冰。");
    expect(w.asked[0]).toContain(pole.look);
    expect(w.asked[0]).toContain("離家北邊約 4 公里");
  });

  it("are written again for a name, a made-up distance or a word that does not pass", async () => {
    const w = writer([line("小美你看"), line("還有 30 公里"), line("今天走好累。晚安")]);
    expect(await w.writer.goodNight({ ...told, km: 4, finds: [pole] })).toBe("今天走好累。晚安");
    expect(w.asked[1]).toContain("不要提到任何人的名字");
    expect(w.asked[2]).toContain("距離只能用材料裡寫的");
  });

  it("fail after three tries, and when the names cannot be read", async () => {
    const w = writer([line("BADWORD"), line(""), line("好".repeat(200)), line("好")]);
    await expect(w.writer.atFind({ ...told, find: pole })).rejects.toThrow("still had problems");
    expect(w.asked).toHaveLength(3);
    const blind = writer([line("好")], null);
    await expect(blind.writer.atFind({ ...told, find: pole })).rejects.toThrow("names");
    expect(blind.asked).toHaveLength(0);
  });

  it("choose among what she may do, and nothing else", async () => {
    const may = ["stay", "walk", "north"] as const;
    const w = writer([{ choice: "walk", km: 2 }, { choice: "home" }, { choice: "home" }]);
    expect(await w.writer.decide({ ...told, may })).toEqual({ choice: "walk", km: 2 });
    expect(w.asked[0]).not.toContain("home:");
    await expect(w.writer.decide({ ...told, may })).rejects.toThrow();
  });
});
