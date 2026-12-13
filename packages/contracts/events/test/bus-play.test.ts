// The queue topics: their tiers and scopes, and payloads as their publishers build them.

import { describe, expect, it } from "vitest";
import { checkBusEvent } from "../src/bus-check.js";
import { busEventRegistry } from "../src/index.js";

const registry = busEventRegistry();
const at = "2026-11-15T00:00:00.000Z";

function problems(topic: string, payload: unknown) {
  return checkBusEvent(registry, topic, payload).problems;
}

describe("tiers and default scopes", () => {
  it.each([
    ["queue.item_activated", null, "short"],
    ["queue.vote_result", null, "short"],
    ["queue.changed", null, "ambient"],
  ])("%s: scope %s, tier %s", (type, scope, tier) => {
    expect(registry.defaults(type)).toEqual({ scope, tier });
  });
});

describe("payloads as they are published", () => {
  it("the queue: an activated item, a vote result, a snapshot with and without a vote", () => {
    const item = {
      id: 1,
      requester: { platform: "discord", id: "u1" },
      requester_name: "Owen",
      kind: "song",
      text: "something",
      context: null,
      created_at: at,
      priority: 0,
      votes: 0,
      state: "active",
      position: null,
    };
    expect(problems("queue.item_activated", item)).toEqual([]);
    expect(
      problems("queue.vote_result", {
        options: ["a", "b"],
        tallies: [2, 1],
        winner: 0,
        winner_option: "a",
        total: 3,
        ended_at: at,
      }),
    ).toEqual([]);
    expect(problems("queue.changed", { items: [item], paused: false })).toEqual([]);
    expect(
      problems("queue.changed", {
        items: [],
        paused: true,
        vote: { options: ["a"], tallies: [0], total: 0, started_at: at, ends_at: at },
      }),
    ).toEqual([]);
  });
});
