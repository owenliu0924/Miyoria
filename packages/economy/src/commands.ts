// The wallet operations of the `/me` panel (docs/archive/design/economy.md §7): `me wallet` (coins and
// check-in), `me checkin`, `me feed`, `me quests` and `me titles`. Same ledger and daily limits as the member
// page, which has the rest (transfers, the board, bounties, messages on the stream).
//
// Every answer is a neutral system card for the member alone, because most name a balance; her own
// reaction to being fed is her normal message.

import {
  ArgKind,
  argSpec,
  type CardBlock,
  type CommandRegistry,
  type CommandReply,
  cardReply,
  commandSpec,
  type Invocation,
  notice,
  SITE,
  withSiteLink,
} from "@miyoria/commands";
import { errorMessage, getLogger, type ServiceLookup } from "@miyoria/runtime/kernel";
import { newId } from "@miyoria/types";
import { STRANGER, WALLET_NODE } from "./economy.js";
import { chatGiftRoutes } from "./gift-chat.js";
import { askGift, giftRoutes } from "./gift-commands.js";
import { mutedText, unlockLines } from "./notices.js";
import {
  type Economy,
  EconomyError,
  EconomyKey,
  FEED_ITEMS,
  type FeedItem,
  type Hunger,
  type WalletView,
} from "./types.js";
import { type Economy2, Economy2Key } from "./v2-types.js";
import { coinName, pronounOf } from "./words.js";

const log = getLogger("economy.commands");

export const PATHS = ["me wallet", "me checkin", "me feed", "me quests", "me titles"] as const;

/**
 * A fresh idempotency key for a press, on the invoker's platform (`discord:<ulid>` on Discord, as
 * before): the platform does not hand a command its interaction id, so a press is its own key.
 */
const pressKey = (inv: Invocation): string => `${inv.context.platform}:${newId()}`;

const HUNGER_WORD: Readonly<Record<Exclude<Hunger, "full">, string>> = {
  ok: "還不餓",
  hungry: "有點餓",
  starving: "餓壞了",
};

const UNAVAILABLE = "錢包現在打不開";

/** The foods the panel has a button for, by the button's label (dessert is web only). */
const FEED_BUTTONS: readonly { item: FeedItem; label: string }[] = [
  { item: "rice", label: "一碗" },
  { item: "big_bowl", label: "鋼盆" },
];

function isFeedItem(raw: string | null | undefined): raw is FeedItem {
  return FEED_ITEMS.includes(raw as FeedItem);
}

/** The wallet as text: the balance, what was earned today, the check-in. */
export function walletText(view: WalletView): string {
  const checkin = view.checked_in_today ? "今天已簽到" : "今天還沒簽到";
  const streak = view.streak > 0 ? `，連續 ${view.streak} 天` : "";
  return `**${view.balance} ${view.currency}**　今天賺了 ${view.today_earned}\n${checkin}${streak}`;
}

/** How hungry she is and what a meal costs. */
export function feedText(view: WalletView): string {
  const lines: string[] = [];
  // "full" is this person's share of the day, not her: she may still be hungry.
  if (view.hungry === "full") lines.push("今天餵她的份用完了，明天再餵");
  else if (view.hungry !== null) lines.push(HUNGER_WORD[view.hungry]);
  const prices = FEED_BUTTONS.flatMap(({ item, label }) => {
    const shop = view.shop.find((s) => s.id === item);
    return shop ? [`${label} ${shop.price} ${view.currency}`] : [];
  });
  if (prices.length > 0) lines.push(prices.join("・"));
  lines.push(`你有 ${view.balance} ${view.currency}`);
  return lines.join("\n");
}

/** A neutral result card (written into the `/me` panel when pressed there), extras muted. */
function result(text: string, muted: string | null = null): CommandReply {
  const blocks: CardBlock[] = [{ type: "text", text }];
  if (muted) blocks.push({ type: "muted", text: muted });
  return cardReply(blocks, { accent: "neutral" });
}

class Handler {
  constructor(readonly services: ServiceLookup) {}

  /** An economy answer: refusals (stranger, limits, full) are plain information, not errors. */
  async #answer(run: () => Promise<CommandReply>): Promise<CommandReply> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof EconomyError) {
        return error.status === 503 ? notice("warn", error.message) : notice("info", error.message);
      }
      log.warn({ error: errorMessage(error) }, "wallet command failed");
      return notice("warn", UNAVAILABLE);
    }
  }

  async #guard(run: (economy: Economy) => Promise<CommandReply>): Promise<CommandReply> {
    const economy = this.services.get(EconomyKey);
    return economy ? this.#answer(() => run(economy)) : notice("warn", UNAVAILABLE);
  }

  wallet(inv: Invocation): Promise<CommandReply> {
    return this.#guard(async (economy) => {
      const view = await economy.wallet(inv.invoker);
      // A stranger or a blocked person: the same plain line as the web page.
      return view.can_earn ? result(walletText(view)) : notice("info", STRANGER);
    });
  }

  checkin(inv: Invocation): Promise<CommandReply> {
    return this.#guard(async (economy) => {
      const view = await economy.wallet(inv.invoker);
      const r = await economy.checkin(inv.invoker);
      const reply = result(
        `簽到了，+${r.gained} ${view.currency}。連續 ${r.streak} 天，現在有 ${r.balance} ${view.currency}。`,
        mutedText(unlockLines(r.unlocked)),
      );
      return withSiteLink(reply, this.services, SITE.me, "抽今天的籤詩");
    });
  }

  /** What is on offer (`me feed` with nothing named). */
  menu(inv: Invocation): Promise<CommandReply> {
    return this.#guard(async (economy) => {
      const view = await economy.wallet(inv.invoker);
      return view.can_earn ? result(feedText(view)) : notice("info", STRANGER);
    });
  }

  feed(inv: Invocation, item: FeedItem): Promise<CommandReply> {
    return this.#guard(async (economy) => {
      const r = await economy.feed(inv.invoker, item, 1, pressKey(inv), inv.context);
      if (!r.accepted) return result(r.message);
      const view = await economy.wallet(inv.invoker);
      return result(
        `${r.message}，花了 ${r.charged} ${view.currency}，剩 ${r.balance}。`,
        mutedText(unlockLines(r.unlocked)),
      );
    });
  }

  async quests(inv: Invocation): Promise<CommandReply> {
    const economy: Economy2 | undefined = this.services.get(Economy2Key);
    if (!economy) return notice("warn", UNAVAILABLE);
    return this.#answer(async () => {
      const view = await economy.quests(inv.invoker, { pick: true });
      if (view.quests.length === 0) return notice("info", STRANGER);
      const lines = view.quests.map(
        (q) =>
          `${q.done ? "✅" : "⬜"} ${q.id === "her_pick" ? `她替你想的：${q.label}` : q.label}`,
      );
      return result(
        lines.join("\n"),
        `每個 ${view.reward}，三個都完成再加 ${view.bonus}${view.bonus_done ? "（已拿到）" : ""}；今天賺了 ${view.earned_today} / ${view.cap}。`,
      );
    });
  }

  /** The titles held and the achievements still ahead (the member page does not list them). */
  async titles(inv: Invocation): Promise<CommandReply> {
    const economy: Economy2 | undefined = this.services.get(Economy2Key);
    if (!economy) return notice("warn", UNAVAILABLE);
    return this.#answer(async () => {
      const view = await economy.achievements(inv.invoker);
      if (view.achievements.length === 0) return notice("info", STRANGER);
      const done = view.achievements.filter((a) => a.unlocked_at !== null);
      const ahead = view.achievements.filter((a) => a.unlocked_at === null);
      const have =
        view.titles.length === 0
          ? "還沒有稱號"
          : `稱號：${view.titles.map((t) => `「${t}」`).join("")}\n${done.map((a) => `✅ ${a.label}`).join("\n")}`;
      const left = ahead.map((a) => `${a.label}（+${a.reward}）`).join("、");
      return result(have, `還沒達成：${left || "都達成了"}`);
    });
  }
}

function unregister(registry: CommandRegistry): void {
  for (const path of PATHS) registry.unregister(path);
}

function register(registry: CommandRegistry, handler: Handler): void {
  const coin = coinName(handler.services);
  const her = pronounOf(handler.services);
  // Every answer may name a balance: only the member sees it.
  const own = { permission: WALLET_NODE, ephemeral: true };
  registry.register(commandSpec("me wallet", `你的${coin}和今天的簽到`, own), (inv) =>
    handler.wallet(inv),
  );
  registry.register(commandSpec("me checkin", `每日簽到，領${coin}`, own), (inv) =>
    handler.checkin(inv),
  );
  registry.register(
    commandSpec("me feed", `用${coin}餵${her}一碗飯，或自己取名送${her}一樣東西`, {
      ...own,
      args: [
        argSpec("item", "要餵什麼", ArgKind.choice(FEED_ITEMS), { required: false }),
        argSpec("thing", "或自己寫要送她什麼（先報價，你確認了才扣）", ArgKind.string, {
          required: false,
        }),
      ],
    }),
    (inv) => {
      // A gift named in words (gift-commands.ts): a quote to confirm, or a fixed food fed at once.
      const thing = inv.str("thing")?.trim() ?? "";
      if (thing !== "")
        return askGift(handler.services, inv, thing, (food) => handler.feed(inv, food));
      const item = inv.str("item");
      return isFeedItem(item) ? handler.feed(inv, item) : handler.menu(inv);
    },
    // The private quote's buttons, and those of the cards of gifts offered in chat (gift-chat.ts).
    { components: [...giftRoutes(handler.services), ...chatGiftRoutes(handler.services)] },
  );
  // Her pick comes from what she remembers of them: only for whoever asked.
  registry.register(commandSpec("me quests", "今天的三個小任務", own), (inv) =>
    handler.quests(inv),
  );
  registry.register(commandSpec("me titles", "你的稱號和成就", own), (inv) => handler.titles(inv));
}

/**
 * Remembers which registry the commands went into, so they can be removed on stop and
 * re-registered when the `commands` module provides a different registry.
 */
export class EconomyCommands {
  #installed: CommandRegistry | null = null;

  /** Registers the commands in `registry` unless already there. */
  install(registry: CommandRegistry, services: ServiceLookup): void {
    if (this.#installed === registry) return;
    this.uninstall();
    try {
      register(registry, new Handler(services));
      this.#installed = registry;
    } catch (error) {
      log.warn({ error: errorMessage(error) }, "could not register wallet commands");
      unregister(registry);
    }
  }

  uninstall(): void {
    if (this.#installed !== null) {
      unregister(this.#installed);
      this.#installed = null;
    }
  }
}
