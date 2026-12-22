// `me wallet`, `me checkin`, `me feed`, `me quests` and `me titles` as the `/me` panel runs them,
// against a fake `Economy`.

import {
  type CardBlock,
  CommandRegistry,
  type CommandReply,
  type ComponentInvocationData,
  Permissions,
  registerPanels,
  replyEphemeral,
  SiteKey,
} from "@miyoria/commands";
import { ServiceRegistry } from "@miyoria/runtime/kernel";
import type { AccountRef, ContextKey } from "@miyoria/types";
import { describe, expect, it } from "vitest";
import { EconomyCommands, PATHS } from "../src/commands.js";
import { STRANGER } from "../src/economy.js";
import {
  type Economy,
  EconomyError,
  EconomyKey,
  type FeedItem,
  type WalletView,
} from "../src/types.js";
import { type Economy2, Economy2Key } from "../src/v2-types.js";

const ctx: ContextKey = { platform: "discord", scope: null, channel: "9", kind: "dm" };
const acct = (id: string): AccountRef => ({ platform: "discord", id });

function view(over: Partial<WalletView> = {}): WalletView {
  return {
    currency: "魚幣",
    balance: 120,
    can_earn: true,
    today_earned: 30,
    checked_in_today: false,
    streak: 2,
    earn: [
      { reason: "checkin", label: "每日簽到", amount: 10, earned_today: 0, cap: 10 },
      { reason: "talked", label: "和她說話", amount: 10, earned_today: 10, cap: 10 },
      { reason: "voice", label: "在語音陪她", amount: 2, earned_today: 4, cap: 20 },
      { reason: "her_gift", label: "她送你的", amount: 0, earned_today: 0, cap: 30 },
    ],
    shop: [
      { id: "rice", kind: "feed", label: "一碗白飯", price: 10, available: true, why: null },
      { id: "big_bowl", kind: "feed", label: "一大碗白飯", price: 40, available: true, why: null },
    ],
    frames: { owned: [], selected: null },
    hungry: "hungry",
    recent: [],
    on_board: false,
    transfer_fee: 0.05,
    ...over,
  };
}

interface Fake {
  economy: Economy;
  calls: string[];
  state: {
    view: WalletView;
    fail: EconomyError | null;
    full: boolean;
  };
}

function fake(): Fake {
  const calls: string[] = [];
  const state = {
    view: view(),
    fail: null as EconomyError | null,
    full: false,
  };
  const economy = {
    wallet: async () => state.view,
    checkin: async () => {
      calls.push("checkin");
      if (state.fail) throw state.fail;
      return { gained: 10, streak: 3, balance: 130 };
    },
    feed: async (_a: AccountRef, item: FeedItem, count: number, key: string) => {
      calls.push(`feed:${item}:${count}:${key}`);
      if (state.fail) throw state.fail;
      if (state.full) {
        return { accepted: false, eaten: 0, charged: 0, balance: 120, message: "她吃飽了,吃不下" };
      }
      return { accepted: true, eaten: 1, charged: 10, balance: 110, message: "她吃了一碗白飯" };
    },
  } as unknown as Economy;
  return { economy, calls, state };
}

function setup(withEconomy = true, site: string | null = null) {
  const f = fake();
  const registry = new CommandRegistry(Permissions.fromStrings(["discord:1"]));
  const services = new ServiceRegistry();
  if (withEconomy) {
    services.provide("test", EconomyKey, f.economy);
    services.provide("test", Economy2Key, {
      quests: async () => ({
        quests: [
          { id: "say_hi", label: "跟她打招呼", done: true },
          { id: "her_pick", label: "陪她聽一首歌", done: false },
        ],
        reward: 10,
        bonus: 20,
        bonus_done: false,
        earned_today: 30,
        cap: 100,
      }),
      achievements: async () => ({
        titles: ["常客"],
        achievements: [
          { id: "a", label: "簽到七天", reward: 20, unlocked_at: "2026-12-01T00:00:00Z" },
          { id: "b", label: "點十首歌", reward: 50, unlocked_at: null },
        ],
      }),
    } as unknown as Economy2);
  }
  if (site !== null) services.provide("test", SiteKey, site);
  new EconomyCommands().install(registry, services);
  registerPanels(registry, { services, site });
  return { ...f, registry };
}

function run(
  registry: CommandRegistry,
  path: string,
  args: Record<string, string | number | boolean> = {},
) {
  return registry.dispatch({
    path: path.split(" "),
    args,
    invoker: acct("5"),
    invoker_display_name: "Bob",
    context: ctx,
    invoker_is_guild_admin: false,
  });
}

function press(
  registry: CommandRegistry,
  customId: string,
  session: ComponentInvocationData["session"],
) {
  return registry.dispatchComponent({
    custom_id: customId,
    invoker: acct("5"),
    invoker_display_name: "Bob",
    context: ctx,
    invoker_is_guild_admin: false,
    session,
  });
}

function buttons(reply: CommandReply) {
  return (reply.card?.blocks ?? [])
    .filter((b): b is Extract<CardBlock, { type: "buttons" }> => b.type === "buttons")
    .flatMap((b) => b.buttons);
}

describe("wallet operations", () => {
  it("everything_that_names_a_balance_is_for_the_member_alone", async () => {
    const { registry, state } = setup();
    for (const path of PATHS) {
      expect(registry.get(path.split(" "))?.ephemeral, path).toBe(true);
    }
    // Drawn into the panel, answered as a message of its own, or refused: never the channel.
    for (const path of ["me wallet", "me checkin", "me feed"]) {
      const reply = await run(registry, path, path === "me feed" ? { item: "rice" } : {});
      expect(reply.text).toMatch(/120|130|110/);
      expect(replyEphemeral(registry.get(path.split(" "))?.ephemeral ?? false, reply)).toBe(true);
    }
    state.fail = new EconomyError(402, "魚幣不夠");
    const refused = await run(registry, "me feed", { item: "rice" });
    expect(replyEphemeral(true, refused)).toBe(true);
  });

  it("the_wallet_is_the_balance_and_the_check_in", async () => {
    const { registry, state } = setup();
    const reply = await run(registry, "me wallet");
    expect(reply.text).toBe("**120 魚幣**　今天賺了 30\n今天還沒簽到，連續 2 天");
    expect(buttons(reply)).toEqual([]);
    state.view = view({ checked_in_today: true });
    expect((await run(registry, "me wallet")).text).toContain("今天已簽到，連續 2 天");
  });

  it("strangers_get_the_plain_line", async () => {
    const { registry, state } = setup();
    state.view = view({ can_earn: false, balance: 0, hungry: null });
    for (const path of ["me wallet", "me feed"]) {
      const reply = await run(registry, path);
      expect(reply.text).toBe(STRANGER);
      expect(reply.tone).toBe("info");
    }
  });

  it("checking_in_links_to_the_fortune_on_the_site_when_there_is_one", async () => {
    const { registry, calls } = setup(true, "https://miyo.example");
    const reply = await run(registry, "me checkin");
    expect(reply.text).toContain("+10 魚幣");
    expect(reply.text).toContain("連續 3 天");
    expect(buttons(reply).map((b) => [b.label, b.url])).toEqual([
      ["抽今天的籤詩", "https://miyo.example/me"],
    ]);
    expect(calls).toEqual(["checkin"]);
    expect(buttons(await run(setup().registry, "me checkin"))).toEqual([]);
  });

  it("feeding_without_a_choice_says_what_is_on_offer", async () => {
    const { registry, calls, state } = setup();
    const reply = await run(registry, "me feed");
    expect(reply.text).toBe("有點餓\n一碗 10 魚幣・鋼盆 40 魚幣\n你有 120 魚幣");
    // Her hunger is words, never the number.
    expect(reply.text).not.toMatch(/0\.\d/);
    expect(calls).toEqual([]);
    state.view = view({ hungry: "full" });
    expect((await run(registry, "me feed")).text).toContain("今天餵她的份用完了，明天再餵");
  });

  it("feeding_charges_once_under_a_key_of_the_platform", async () => {
    const { registry, calls } = setup();
    const reply = await run(registry, "me feed", { item: "big_bowl" });
    expect(reply.text).toContain("她吃了一碗白飯，花了 10 魚幣，剩 110。");
    expect(calls[0]).toMatch(/^feed:big_bowl:1:discord:/);
    expect((await run(registry, "me feed", { item: "gold" })).tone).toBe("warn");
    expect(calls).toHaveLength(1);
  });

  it("refusals_are_neutral_information", async () => {
    const { registry, state } = setup();
    state.full = true;
    const full = await run(registry, "me feed", { item: "rice" });
    expect(full.text).toBe("她吃飽了,吃不下");
    expect(full.tone).toBeUndefined();
    state.fail = new EconomyError(409, "今天已經簽到過了");
    const again = await run(registry, "me checkin");
    expect(again.text).toBe("今天已經簽到過了");
    expect(again.tone).toBe("info");
    state.fail = new EconomyError(503, "帳本現在連不上");
    expect((await run(registry, "me checkin")).tone).toBe("warn");
  });

  it("quests_and_titles_are_listed", async () => {
    const { registry } = setup();
    const quests = (await run(registry, "me quests")).text;
    expect(quests).toContain("✅ 跟她打招呼");
    expect(quests).toContain("⬜ 她替你想的：陪她聽一首歌");
    expect(quests).toContain("今天賺了 30 / 100");
    const titles = (await run(registry, "me titles")).text;
    expect(titles).toContain("稱號：「常客」");
    expect(titles).toContain("✅ 簽到七天");
    expect(titles).toContain("還沒達成：點十首歌（+50）");
  });

  it("without_the_economy_every_answer_says_so", async () => {
    const { registry } = setup(false);
    for (const path of PATHS) {
      expect((await run(registry, path)).tone, path).toBe("warn");
    }
  });

  it("the_me_panel_shows_the_wallet_and_checks_in_in_place", async () => {
    const { registry, calls } = setup();
    const me = await run(registry, "me");
    expect(me.text).toContain("120 魚幣");
    expect(me.text).toContain("跟她打招呼");
    const id = buttons(me).find((b) => b.label === "簽到")?.id ?? "";
    const outcome = await press(registry, id, {
      initiator: acct("5"),
      initiator_only: true,
      data: null,
    });
    expect(calls).toEqual(["checkin"]);
    expect(outcome?.ephemeral).toBe(true);
    if (outcome?.result.type !== "update") throw new Error("expected an update");
    expect(outcome.result.reply.text).toContain("簽到了，+10 魚幣");
  });

  it("uninstalling_removes_them", () => {
    const registry = new CommandRegistry();
    const commands = new EconomyCommands();
    commands.install(registry, new ServiceRegistry());
    expect(registry.specs().map((x) => x.path.join(" "))).toEqual([...PATHS].sort());
    commands.uninstall();
    expect(registry.specs()).toEqual([]);
  });
});
