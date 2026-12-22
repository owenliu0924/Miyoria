// What she thinks of for a five-star picture: a form that can be drawn, a title that names nobody
// else, one more try told what was wrong, and nothing of someone she says nothing about.

import { LlmRouterKey } from "@miyoria/llm/llm";
import { describe, expect, it } from "vitest";
import { type PictureFor, pictureIdea } from "../src/picture-artist.js";
import type { ApiState } from "../src/state.js";

const ALICE: PictureFor = {
  call_name: "阿明",
  memories: ["一起在雨裡等公車"],
  names: { own: ["阿明"], others: ["小美"] },
};
const GOOD = {
  title: "雨停前別走",
  form: {
    action: "holds a broken umbrella up with both hands",
    place: "at a bus stop in the rain",
    props: ["a paper bag"],
    face: "pout",
    outfit: "maid",
    light: "street_lamp",
    camera: "eye_level",
  },
};

function stateWith(answers: unknown[]) {
  const asked: string[] = [];
  const router = {
    async complete(_role: string, request: { messages: { content: unknown }[] }) {
      asked.push(JSON.stringify(request.messages));
      return { text: JSON.stringify(answers.shift()), tool_calls: [], usage: null };
    },
  };
  const state = {
    optional: (key: unknown) => (key === LlmRouterKey ? router : undefined),
    publicSide: { passes: () => true },
  } as unknown as ApiState;
  return { state, asked };
}
const signal = new AbortController().signal;

describe("her idea for a five-star picture", () => {
  it("is drawn in the deluxe style, from what she remembers of them", async () => {
    const { state, asked } = stateWith([GOOD]);
    const idea = await pictureIdea(state, ALICE, signal);
    expect(idea).toMatchObject({ title: "雨停前別走", kind: "own", form: { style: "deluxe" } });
    expect(asked[0]).toContain("一起在雨裡等公車");
  });

  it("is asked again with what is wrong: a name, a hand told nothing", async () => {
    const { state, asked } = stateWith([
      { title: "小美也在", form: { ...GOOD.form, action: "waits" } },
      GOOD,
    ]);
    expect((await pictureIdea(state, ALICE, signal)).title).toBe("雨停前別走");
    expect(asked[1]).toContain("say what her hands are doing");
    expect(asked[1]).toContain("不要提到別人");
  });

  it("fails after three tries, and tells nothing of someone she says nothing about", async () => {
    const bad = { ...GOOD, title: "" };
    const { state, asked } = stateWith([bad, bad, bad, GOOD]);
    await expect(pictureIdea(state, null, signal)).rejects.toThrow("title");
    expect(asked).toHaveLength(3);
    expect(asked[0]).not.toContain("阿明");
  });
});
