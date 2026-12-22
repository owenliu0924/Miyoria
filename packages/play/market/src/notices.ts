// What the market posts in Discord (docs/archive/design/v5-play.md §11.4): neutral system cards, never
// her words, with buttons that `/me lottery` routes (`commands.ts`), so nobody has to type a
// command to take part: the lottery's week (buy buttons) and its draw.
//
// Each goes out with its picture above it when one can be drawn (`pictures.ts`); these cards are
// the text under it, and all there is without one.
//
// Names are people's display names: Markdown in them is escaped.

import { type CardBlock, type CommandReply, cardReply, componentId } from "@miyoria/commands";
import type { MarketConfig } from "./config.js";
import type { LotteryView } from "./service.js";
import type { LotteryWeek } from "./store.js";

export type CommandReplyLike = CommandReply;

/** The routes of the market's controls (declared by `/me lottery`). */
export const ROUTES = {
  buy: "market:lottery:buy",
  lotteryRefresh: "market:lottery:refresh",
} as const;

/** The ticket counts the lottery's buttons buy. */
export const BUY_COUNTS = [1, 5] as const;

/** Display names come from people: no Markdown in them. */
export function md(text: string): string {
  return text.replace(/[\\*_`~|>#[\]()<@]/g, (c) => `\\${c}`);
}

/** A Discord timestamp, shown in the reader's own time zone. */
function when(iso: string, style: "R" | "f" = "R"): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? `<t:${Math.floor(ms / 1000)}:${style}>` : iso;
}

/** The lottery's week: what a ticket costs, how it is drawn, the buy buttons. */
export function lotteryNotice(view: LotteryView, config: MarketConfig): CommandReply {
  const share = Math.round(view.prize_share * 100);
  const lines = [
    `一張 ${view.price} ${view.currency},一個人一週最多 ${view.per_person} 張。`,
    `開獎:${when(view.draw_at, "f")}(${when(view.draw_at)})`,
    `目前 ${view.buyers} 人買了 ${view.tickets} 張,獎池 ${Math.floor(view.pot * view.prize_share)} ${view.currency}`,
  ];
  if (view.mine !== null) lines.push(`你有 ${view.mine.tickets} 張`);
  const blocks: CardBlock[] = [{ type: "text", text: lines.join("\n") }];
  blocks.push({
    type: "muted",
    text: `賣出的${share}% 是獎金,其餘燒掉;依張數抽一個人。少於 ${config.lottery_min_buyers} 個人買就不開獎、全額退回。`,
  });
  blocks.push({
    type: "buttons",
    buttons: [
      ...BUY_COUNTS.filter((n) => n <= view.per_person).map((n, i) => ({
        id: componentId(ROUTES.buy, n),
        label: `買 ${n} 張`,
        style: i === 0 ? ("primary" as const) : ("secondary" as const),
        disabled: !view.running || view.state !== "open",
      })),
      { id: componentId(ROUTES.lotteryRefresh), label: "重新整理", style: "secondary" as const },
    ],
  });
  return cardReply(blocks, { accent: "neutral", title: "每週樂透" });
}

/** The week's draw. */
export function lotteryResultNotice(
  w: LotteryWeek,
  config: MarketConfig,
  currency: string,
): CommandReply {
  if (w.status === "refunded") {
    return cardReply(
      [
        {
          type: "text",
          text: `這週的樂透只有 ${w.buyers} 個人買(要 ${config.lottery_min_buyers} 個人),不開獎,${w.tickets} 張全額退回。`,
        },
      ],
      { accent: "neutral", title: "每週樂透" },
    );
  }
  return cardReply(
    [
      {
        type: "text",
        text: `這週的樂透開獎了:${md(w.winner?.name ?? "")} 抽中,獎金 ${w.prize} ${currency}。`,
      },
      {
        type: "muted",
        text: `一共 ${w.buyers} 人、${w.tickets} 張,賣出 ${w.pot},燒掉 ${w.burned}。`,
      },
    ],
    { accent: "neutral", title: "每週樂透" },
  );
}
