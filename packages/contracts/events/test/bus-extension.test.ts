// The open namespace: extension topics.

import { describe, expect, it } from "vitest";
import { checkBusEvent } from "../src/bus-check.js";
import { busEventRegistry } from "../src/index.js";

const registry = busEventRegistry();

function problems(topic: string, payload: unknown) {
  return checkBusEvent(registry, topic, payload).problems;
}

describe("families", () => {
  it("an extension's topics are `ext.**`, but its task events are not", () => {
    expect(registry.familyOf("ext.hello.ping")).toBe("ext.**");
    expect(registry.familyOf("ext.a.b.c")).toBe("ext.**");
    expect(registry.resolve("ext.hello.task.done")?.type).toBe("**.task.done");
    // The games' namespace went with them (2026-12): nothing covers it now.
    expect(registry.resolve("game.minecraft.death")).toBeNull();
  });

  it("tiers and default scopes", () => {
    expect(registry.defaults("ext.hello.ping")).toEqual({ scope: null, tier: "short" });
  });
});

describe("payloads as they are published", () => {
  it("an extension event is any JSON value", () => {
    for (const value of [null, 1, "x", [1, { a: null }], { deep: { list: [true] } }]) {
      expect(problems("ext.hello.ping", value)).toEqual([]);
    }
  });
});
