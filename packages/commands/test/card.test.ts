import { ServiceRegistry } from "@miyoria/runtime/kernel";
import { type KeepsakeCard, type KeepsakeCards, KeepsakesKey } from "@miyoria/types";
import { describe, expect, it } from "vitest";
import { CommandRegistry, registerCard } from "../src/index.js";
import { guildContext, inv } from "./helpers.js";

const LATEST = {
  serial: "MY-0007",
  number: 7,
  rarity: "SR",
  foil: true,
  line: "這張給你",
} as KeepsakeCard;

function setup(cards: Partial<KeepsakeCards> | Error | null, site: string | null) {
  const services = new ServiceRegistry();
  const asked: string[] = [];
  if (cards !== null) {
    // Any other call (drawing a card spends coins) fails the test.
    const keepsakes = new Proxy(
      {
        cardsToday: async () => {
          asked.push("cardsToday");
          if (cards instanceof Error) throw cards;
          return { keepsake: null, latest: null, ...cards };
        },
        cardImage: undefined,
      } as Record<string, unknown>,
      {
        get: (target, key) => {
          if (!(key in target)) throw new Error(`/card called ${String(key)}`);
          return target[key as string];
        },
      },
    );
    services.provide("test", KeepsakesKey, keepsakes as never);
  }
  const registry = new CommandRegistry();
  registerCard(registry, services, site);
  return { registry, asked, run: () => registry.dispatch(inv("card", "5", {}, guildContext)) };
}

describe("/card", () => {
  it("shows the latest card and the way to the rest, for the member alone", async () => {
    const { registry, run, asked } = setup({ latest: LATEST }, "https://miyo.example");
    expect(registry.get(["card"])).toMatchObject({ ephemeral: true, args: [] });
    const reply = await run();
    expect(reply.text).toContain("第 7 張");
    expect(reply.text).toContain("MY-0007");
    const buttons = reply.card?.blocks.flatMap((b) => (b.type === "buttons" ? b.buttons : []));
    expect(buttons?.map((b) => b.url)).toEqual(["https://miyo.example/me/cards"]);
    // It only looked.
    expect(asked).toEqual(["cardsToday"]);
  });

  it("says so without a card, a site or the api", async () => {
    const none = await setup({}, null).run();
    expect(none.text).toContain("你還沒有卡片");
    expect(none.card?.blocks.some((b) => b.type === "buttons")).toBe(false);
    expect((await setup(null, null).run()).text).toContain("看不到");
    expect((await setup(new Error("down"), null).run()).tone).toBe("warn");
  });
});
