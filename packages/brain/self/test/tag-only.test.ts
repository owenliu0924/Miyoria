// 2026-11-29 in the channel: `<沉默/>`, `<感受>` and `</感受>` went out as her message. A line that
// is only tags nothing reads is the last guard's: not sent, not said, the step silent, the raw
// text in the log; her translated tags are read as the tags they name.

import { getLogger, type Logger } from "@miyoria/runtime/kernel";
import { describe, expect, it } from "vitest";
import { feelOfRepair } from "../src/feel-repair.js";
import { StepText } from "../src/screens.js";
import { rig, say } from "./harness.js";

function run(unit: "line" | "sentence", parts: readonly string[]) {
  const s = new StepText(unit);
  const out = parts.flatMap((p) => s.push(p));
  const lines = [...out, ...s.finish()].map((l) => l.text);
  return { lines, screen: s };
}

function recordingLog(): { log: Logger; warns: [Record<string, unknown>, string | undefined][] } {
  const warns: [Record<string, unknown>, string | undefined][] = [];
  const base = getLogger("brain.self.tag-only.test");
  const log: Logger = {
    ...base,
    warn: ((fields: object | string, message?: string) => {
      if (typeof fields === "object") warns.push([fields as Record<string, unknown>, message]);
    }) as Logger["warn"],
    child: () => log,
  };
  return { log, warns };
}

describe("a line of only tags", () => {
  it("is not sent or said, and the step is silent", () => {
    for (const unit of ["line", "sentence"] as const) {
      for (const text of ["<某某/>", "<x></x>", "<思考>\n</思考>", "< 嗯 />\n<a/><b/>"]) {
        const { lines, screen } = run(unit, [text]);
        expect(lines, `${unit} ${text}`).toEqual([]);
        expect(screen.silence, `${unit} ${text}`).toBe(true);
        expect(screen.tagOnly.length, `${unit} ${text}`).toBeGreaterThan(0);
      }
    }
  });

  it("the reply seen live goes nowhere, at any chunk boundary", () => {
    const whole = "<沉默/>\n<感受>\n</感受>";
    for (const unit of ["line", "sentence"] as const) {
      for (let i = 0; i <= whole.length; i++) {
        const { lines, screen } = run(unit, [whole.slice(0, i), whole.slice(i)]);
        expect(lines, `${unit} split at ${i}`).toEqual([]);
        expect(screen.silence, `${unit} split at ${i}`).toBe(true);
      }
    }
  });

  it("words with a stray tag go out as they are", () => {
    for (const unit of ["line", "sentence"] as const) {
      expect(run(unit, ["好啦 <某某/>"]).lines, unit).toEqual(["好啦 <某某/>"]);
      expect(run(unit, ["<x>好</x>"]).lines, unit).toEqual(["<x>好</x>"]);
      const { lines, screen } = run(unit, ["好啊\n<某某/>\n"]);
      expect(lines, unit).toEqual(["好啊"]);
      expect(screen.silence, unit).toBe(false);
    }
  });

  it("Discord markup, links and brackets that are no tag are words", () => {
    for (const text of [
      "<:miyo_smug:112233>",
      "<a:dance:445566>",
      "<t:1794350884:R>",
      "<@123456789>",
      "<#987654321>",
      "</help:123456789>",
      "<https://example.com>",
      "<_<",
      "<3",
      "我愛你 <3",
    ]) {
      expect(run("line", [text]).lines, text).toEqual([text]);
    }
  });
});

describe("in a run", () => {
  it("only tags is a silent run with no fixed line, and the raw text is logged", async () => {
    const { log, warns } = recordingLog();
    const r = await rig([say("<某某/>\n<x></x>")], { log });
    r.line("Owen", "@她 嗯");
    const result = await r.run();
    expect(result.outcome).toBe("silent");
    expect(r.outlet.lines).toEqual([]);
    const warned = warns.find(([, message]) => message?.includes("only tags"));
    expect(warned?.[0].lines).toEqual(["<某某/>", "<x></x>"]);
  });

  it("the translated reply seen live is silence, its feel block kept", async () => {
    const r = await rig([say("<沉默/>\n\n<feel>\n我: 平靜 弱\n</feel>")]);
    r.line("Owen", "@她 嗯");
    const result = await r.run();
    expect(result.outcome).toBe("silent");
    expect(r.outlet.lines).toEqual([]);
    expect(result.feel.map((f) => f.trim())).toEqual(["我: 平靜 弱"]);
  });
});

describe("a repaired feel block under a translated name", () => {
  it("is read like <feel>", () => {
    expect(feelOfRepair("<感受>\n我: 平靜 弱\n</感受>")).toEqual(["我: 平靜 弱\n"]);
    expect(feelOfRepair("<感覺>我: 開心 中</feel>")).toEqual(["我: 開心 中\n"]);
  });
});
