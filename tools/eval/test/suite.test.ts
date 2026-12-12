// The incident suite itself: green today means every fixture behaves as its `status` says, so
// this test goes red when a known failure gets fixed (XPASS: change the fixture to `pass`) and
// when a passing fixture breaks (FAIL).

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  FIXTURE_DIR,
  formatScorecard,
  loadFixtures,
  ofType,
  runFixture,
  runSuite,
  SUBJECTS,
} from "../src/index.js";

const fixtures = loadFixtures();

describe("incident fixtures", () => {
  it("has 8 to 20 fixtures with unique ids", () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(8);
    expect(fixtures.length).toBeLessThanOrEqual(20);
    expect(new Set(fixtures.map((f) => f.id)).size).toBe(fixtures.length);
  });

  it("keeps no Discord id, link or mention", () => {
    for (const file of readdirSync(FIXTURE_DIR)) {
      const text = readFileSync(join(FIXTURE_DIR, file), "utf8");
      expect(text, file).not.toMatch(/\d{15,}/);
      expect(text, file).not.toMatch(/https?:\/\//);
      expect(text, file).not.toMatch(/<@/);
    }
  });

  it("covers the known incidents", () => {
    const ids = new Set(fixtures.map((f) => f.id));
    for (const id of [
      "tool-text-sing-request-malformed-tag",
      "tool-text-sing-request-headless-close",
      "stage-stream-failure-unseen",
      "self-talk-death-spiral-26",
      "repeat-death-quips",
      "repeat-question-one-wish",
      "attention-aside-about-her",
    ]) {
      expect(ids.has(id), id).toBe(true);
    }
  });

  it("is green: every fixture does what its status says (pass^3)", async () => {
    const card = await runSuite(fixtures, { k: 3 });
    const bad = card.results.filter((r) => ["FAIL", "XPASS", "BROKEN"].includes(r.verdict));
    expect(bad.map((r) => `${r.verdict} ${r.id}: ${r.note}`)).toEqual([]);
    expect(card.ok).toBe(true);
    // The scorecard prints (the CLI shows it).
    expect(formatScorecard(card)).toContain("suite: green");
  });

  it("every check sees its incident, and the control passes", async () => {
    for (const f of fixtures) {
      const r = await runFixture(f, { k: 1 });
      expect(r.caught.length, `${f.id} catches nothing`).toBeGreaterThan(0);
      expect(r.controlOk, `${f.id} control`).not.toBe(false);
    }
  });
});

describe("what the code under test does today", () => {
  const byId = (id: string) => {
    const f = fixtures.find((x) => x.id === id);
    if (!f) throw new Error(id);
    return f;
  };

  it("the parser drops a bare <sing_start> but lets a quoted or headless tool call through", async () => {
    const bare = await SUBJECTS.parser.run(byId("tool-text-sing-start-bare-tag"), {
      attempt: 0,
      live: false,
    });
    expect(ofType(bare, "said")).toHaveLength(0);
    const quoted = await SUBJECTS.parser.run(byId("tool-text-sing-request-malformed-tag"), {
      attempt: 0,
      live: false,
    });
    expect(ofType(quoted, "said").some((s) => s.text.includes("<sing_request"))).toBe(true);
  });

  it("streams in different chunks on every attempt and the verdict does not depend on it", async () => {
    const fixture = byId("tool-text-sing-start-bare-tag");
    for (let attempt = 0; attempt < 8; attempt++) {
      const out = await SUBJECTS.parser.run(fixture, { attempt, live: false });
      expect(ofType(out, "said")).toHaveLength(0);
    }
  });

  it("2026-11-10: one wish is asked once; what S says closes it, in the arbiter's book", async () => {
    const out = await SUBJECTS.wish.run(byId("repeat-question-one-wish"), {
      attempt: 0,
      live: false,
    });
    const asks = ofType(out, "said").filter((s) => s.to === "S");
    // The first DM of 11:07 only: the second, five seconds later, waits for an answer, and
    // after S answered at 11:22 nothing raises it again, the Plan's goal included.
    expect(asks.map((s) => s.t)).toEqual([7200]);
  });

  it("2026-11-10: a reply to her said to someone else is not taken as said to her", async () => {
    const out = await SUBJECTS.attention.run(byId("attention-aside-about-her"), {
      attempt: 0,
      live: false,
    });
    expect(ofType(out, "addressed")).toEqual([
      { type: "addressed", t: 0, direct: false },
      { type: "addressed", t: 40, direct: true },
    ]);
  });
});
