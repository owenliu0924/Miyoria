// 2026-11-29 in the channel: `<沉默/>`, `<感受>` and `</感受>` went out as her message. The model
// had translated the names of her tags; each translation is the tag it names (`TAG_ALIASES`).

import { describe, expect, it } from "vitest";
import { Expression, ExpressionParser, type Segment, TAG_ALIASES } from "../src/index.js";

const text = (t: string): Segment => ({ type: "text", text: t });
const SILENCE: Segment = { type: "silence" };

/** Parses `chunks` and merges adjacent text segments; `feel_start` is left out. */
function parseChunks(chunks: string[]): Segment[] {
  const parser = new ExpressionParser();
  const raw: Segment[] = [];
  for (const c of chunks) raw.push(...parser.push(c));
  raw.push(...parser.finish());
  const out: Segment[] = [];
  for (const seg of raw) {
    if (seg.type === "feel_start") continue;
    const prev = out.at(-1);
    if (prev?.type === "text" && seg.type === "text") prev.text += seg.text;
    else out.push(seg);
  }
  return out;
}

/** The same segments whole, split at every point, and one character at a time. */
function everySplit(whole: string, expected: Segment[]): void {
  expect(parseChunks([whole]), whole).toEqual(expected);
  for (let i = 0; i <= whole.length; i++) {
    expect(parseChunks([whole.slice(0, i), whole.slice(i)]), `${whole} split at ${i}`).toEqual(
      expected,
    );
  }
  expect(parseChunks([...whole]), `${whole} by character`).toEqual(expected);
}

describe("translated tag names", () => {
  it("each silence alias, in each shape, is silence", () => {
    for (const name of TAG_ALIASES.silence) {
      for (const tag of [`<${name}/>`, `<${name}>`, `< ${name} />`, `<${name} >`]) {
        everySplit(tag, [SILENCE]);
        const e = Expression.parse(`${tag}\n其實我想說`);
        expect(e.silence && e.isSilent(), tag).toBe(true);
      }
    }
  });

  it("each feel alias opens and closes a block, mixed pairs too", () => {
    const feel = (t: string): Segment => ({ type: "feel", text: t });
    for (const name of TAG_ALIASES.feel) {
      for (const [open, close] of [
        [`<${name}>`, `</${name}>`],
        [`<${name}>`, "</feel>"],
        ["<feel>", `</${name}>`],
        [`< ${name} >`, `</ ${name} >`],
      ]) {
        everySplit(`好啊。${open}\n我: 平靜 弱\n${close}`, [
          text("好啊。"),
          feel("\n我: 平靜 弱\n"),
        ]);
      }
      everySplit(`<${name}/>好`, [feel(""), text("好")]);
    }
  });

  it("the reply seen live is silence and a feel block, nothing to show", () => {
    for (const whole of [
      "<沉默/>\n<感受>\n</感受>",
      "<沉默/>\n\n<feel>\n我: 平靜 弱\n</feel>",
      "<沈默/>\n<感覺>\n我: 平靜\n</feel>",
    ]) {
      for (let i = 0; i <= whole.length; i++) {
        const e = new Expression();
        for (const s of parseChunks([whole.slice(0, i), whole.slice(i)])) e.apply(s);
        expect(e.silence, `${whole} split at ${i}`).toBe(true);
        expect(e.text, `${whole} split at ${i}`).not.toContain("<");
        expect(e.feel.length, `${whole} split at ${i}`).toBe(1);
      }
    }
  });

  it("each emotion alias is an emotion, full-width colon and intensity too", () => {
    for (const name of TAG_ALIASES.emo) {
      everySplit(`<${name}:開心>好啊`, [{ type: "emotion", emotion: "開心" }, text("好啊")]);
      everySplit(`<${name}：smug 0.5>哼`, [
        { type: "emotion", emotion: "smug", intensity: 0.5 },
        text("哼"),
      ]);
    }
    // Translated as a thinking block, it is still one.
    expect(Expression.parse("<情緒:thinking>先想想</emo:thinking>好").text).toBe("好");
  });

  it("each pause alias is a pause", () => {
    for (const name of TAG_ALIASES.pause) {
      everySplit(`嗯<${name} 500/>好`, [text("嗯"), { type: "pause", ms: 500 }, text("好")]);
      everySplit(`嗯<${name}/>好`, [text("嗯"), { type: "pause", ms: 300 }, text("好")]);
    }
  });

  it("a name in brackets that is not a whole tag stays text", () => {
    for (const line of [
      "<沉默的羔羊>很好看",
      "<感受到了嗎>",
      "<情緒>不穩",
      "<表情:這個名字長到不像是一個情緒的名稱了吧>",
      "<停頓很久>",
      "<停頓 abc/>",
      "</沉默>",
      "<感受:x>",
      "< 沉 >",
      "a < b",
      "結尾<沉",
      "結尾<感受",
      "<看什麼>",
      "<div>好</div>",
    ]) {
      const e = Expression.parse(line);
      expect(`${e.text}${e.silence ? "!silence" : ""}`, line).toBe(line.replace(/<\/?div>/g, ""));
    }
    // Unfinished at the end of a chunk it waits, then is text.
    const p = new ExpressionParser();
    expect(p.push("好<沉")).toEqual([text("好")]);
    expect(p.push("香>")).toEqual([text("<沉香>")]);
  });

  it("aliases in code stay as they are", () => {
    const code = "```\n<沉默/> <感受> <情緒:開心>\n```";
    expect(Expression.parse(code).text).toBe(code);
    expect(Expression.parse("寫 `<沉默/>` 就好").text).toBe("寫 `<沉默/>` 就好");
  });
});
