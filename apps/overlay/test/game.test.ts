import { describe, expect, it } from "vitest";
import { parseConfig } from "../src/config.js";
import { parseMessage } from "../src/feed.js";
import { clock, progressOf } from "../src/game-view.js";

const play = {
  title: "A - B [C]",
  phase: "playing",
  stars: 5.8,
  elapsed_ms: 45_000,
  duration_ms: 90_000,
  accuracy: 0.98,
  combo: 12,
  max_combo: 40,
  miss: 1,
};
const parse = (p: unknown) => parseMessage(JSON.stringify({ type: "game", play: p }));

describe("the game layout", () => {
  it("reads how the game goes, and drops numbers that make no sense", () => {
    expect(parse(play)).toStrictEqual({ type: "game", play });
    expect(parse(null)).toStrictEqual({ type: "game", play: null });
    expect(parse({ ...play, title: " " })).toBeNull();
    expect(parse({ ...play, accuracy: 7, combo: "x", duration_ms: 0 })).toMatchObject({
      play: { accuracy: null, combo: 0, duration_ms: null },
    });
  });

  it("knows the time and how far it is", () => {
    expect(clock(65_400)).toBe("1:05");
    expect(progressOf({ elapsed_ms: 45_000, duration_ms: 90_000 })).toBe(0.5);
    expect(progressOf({ elapsed_ms: 95_000, duration_ms: 90_000 })).toBe(1);
    expect(progressOf({ elapsed_ms: 5_000, duration_ms: null })).toBe(0);
    expect(parseConfig("?layout=game").layout).toBe("game");
  });
});
