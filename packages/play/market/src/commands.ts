// `/me lottery` (docs/archive/design/v5-play.md §11.4): no new top-level command, an entry under `/me`
// beside the wallet, `/game lottery` for everyone in the channel, and the routes of the buttons on
// the notices the market posts (`notices.ts`), so people take part by pressing buttons rather than
// typing.
//
// - `/me lottery`: the week (only the invoker sees it: their own tickets); `count:` buys. The
//   notice's buy buttons answer only the buyer; who bought is not shown before the draw.
//
// Every answer is a neutral system card. Her own accounts are refused by the service.

import {
  type AnyComponentRoute,
  ArgKind,
  argSpec,
  type CommandRegistry,
  type CommandReply,
  ComponentResult,
  cardReply,
  commandSpec,
  defineRoute,
  intParam,
  notice,
} from "@miyoria/commands";
import { type AccountRef, type ContextKey, newId } from "@miyoria/types";
import { BUY_COUNTS, lotteryNotice, ROUTES } from "./notices.js";
import { withPicture } from "./pictures.js";
import type { MarketRefusal, MarketService } from "./service.js";

export const PATHS = ["me lottery", "game lottery"] as const;

/** The wallet's node: a role without it, like `blocked`, cannot take part. */
const NODE = "me.wallet";
const OFF = "樂透現在沒有開";

function refusal(r: MarketRefusal): CommandReply {
  return notice(r.status === 503 ? "warn" : "info", r.message);
}

function result(text: string): CommandReply {
  return cardReply([{ type: "text", text }], { accent: "neutral" });
}

/** The market of where a command or a button was used (its Space; a DM's is the primary's). */
type MarketAt = (context: ContextKey | null) => MarketService | null;

export function registerCommands(registry: CommandRegistry, service: MarketAt): void {
  const run = async (
    inv: { context: ContextKey },
    fn: (market: MarketService) => Promise<CommandReply>,
  ): Promise<CommandReply> => {
    const market = service(inv.context);
    return market === null ? notice("info", OFF) : fn(market);
  };
  const runComponent = async (
    inv: { context: ContextKey },
    fn: (market: MarketService) => Promise<ComponentResult>,
  ): Promise<ComponentResult> => {
    const market = service(inv.context);
    return market === null ? ComponentResult.reply(notice("info", OFF)) : fn(market);
  };

  const lotteryRoutes: AnyComponentRoute[] = [
    defineRoute<number>({
      route: ROUTES.buy,
      ephemeral: true,
      parse: (p) => {
        const n = intParam(p[0]);
        return n !== null && (BUY_COUNTS as readonly number[]).includes(n) ? n : null;
      },
      handle: (inv, count) =>
        runComponent(inv, async (market) =>
          ComponentResult.reply(await buy(market, inv.invoker, count, inv.context.platform)),
        ),
    }),
    {
      route: ROUTES.lotteryRefresh,
      handle: (inv) =>
        runComponent(inv, async (market) =>
          ComponentResult.update(await lotteryCard(market, null)),
        ),
    },
  ];

  registry.register(
    commandSpec("me lottery", "每週樂透:看這週的獎池和你的張數,或買彩券", {
      args: [argSpec("count", "要買幾張(一個人一週有上限)", ArgKind.integer, { required: false })],
      permission: NODE,
      ephemeral: true,
    }),
    (inv) =>
      run(inv, async (market) => {
        const count = inv.int("count");
        if (count !== null && count !== undefined) {
          return buy(market, inv.invoker, count, inv.context.platform);
        }
        return lotteryCard(market, inv.invoker);
      }),
    { components: lotteryRoutes },
  );

  // The week's pot for everyone in the channel (owner 2026-11-18): the same card as the weekly
  // notice, with nobody's own tickets on it. Its buttons are the routes `/me lottery` declares,
  // so a purchase from it is still answered only to the buyer.
  registry.register(
    commandSpec("game lottery", "每週樂透:把這週的獎池和開獎時間貼在這個頻道(大家都看得到)", {
      permission: NODE,
    }),
    (inv) => run(inv, async (market) => lotteryCard(market, null)),
  );
}

async function buy(
  market: MarketService,
  account: Parameters<MarketService["buyTickets"]>[0],
  count: number,
  platform: string,
): Promise<CommandReply> {
  // The platform does not hand a command its interaction id, so a press is its own key.
  const r = await market.buyTickets(account, count, `${platform}:${newId()}`);
  if (!r.ok) return refusal(r);
  const left = r.balance === null ? "" : `,剩 ${r.balance}`;
  const done = result(`買了 ${r.count} 張,這週你一共 ${r.mine} 張。花了 ${r.charged}${left}。`);
  // Paid already: the week's picture with their tickets is drawn after, best-effort.
  const picture = await market
    .lotteryView(account)
    .then((view) => market.lotteryPicture(view))
    .catch(() => null);
  return withPicture(done, picture);
}

/**
 * The lottery's week, with its picture above it when one can be drawn. `viewer`: whose own tickets
 * it shows (`null` for the channel's notice, which everyone sees).
 */
async function lotteryCard(
  market: MarketService,
  viewer: AccountRef | null,
): Promise<CommandReply> {
  const view = await market.lotteryView(viewer);
  return withPicture(lotteryNotice(view, market.config), await market.lotteryPicture(view));
}

export function unregisterCommands(registry: CommandRegistry): void {
  for (const path of PATHS) registry.unregister(path);
}
