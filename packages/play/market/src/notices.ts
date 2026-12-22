// What the market posts in Discord (docs/archive/design/v5-play.md §11.4): neutral system cards, never
// her words: the lottery's week, with a link to the site where tickets are bought, and its draw.
//
// Each goes out with its picture above it when one can be drawn (`pictures.ts`); these cards are
// the text under it, and all there is without one.
//
// Names are people's display names: Markdown in them is escaped.

import { type CardBlock, type CommandReply, cardReply, SITE, siteLinks } from "@miyoria/commands";
import type { MarketConfig } from "./config.js";
import type { LotteryView } from "./service.js";
import type { LotteryWeek } from "./store.js";

export type CommandReplyLike = CommandReply;

/** Display names come from people: no Markdown in them. */
export function md(text: string): string {
  return text.replace(/[\\*_`~|>#[\]()<@]/g, (c) => `\\${c}`);
}

/** A Discord timestamp, shown in the reader's own time zone. */
function when(iso: string, style: "R" | "f" = "R"): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? `<t:${Math.floor(ms / 1000)}:${style}>` : iso;
}

/**
 * The lottery's week: what a ticket costs, how it is drawn, and where to buy one (`site`: the
 * site's origin, `null` when the config names none).
 */
export function lotteryNotice(
  view: LotteryView,
  config: MarketConfig,
  site: string | null,
): CommandReply {
  const share = Math.round(view.prize_share * 100);
  const lines = [
    `一張 ${view.price} ${view.currency},一個人一週最多 ${view.per_person} 張。`,
    `開獎:${when(view.draw_at, "f")}(${when(view.draw_at)})`,
    `目前 ${view.buyers} 人買了 ${view.tickets} 張,獎池 ${Math.floor(view.pot * view.prize_share)} ${view.currency}`,
  ];
  const blocks: CardBlock[] = [{ type: "text", text: lines.join("\n") }];
  blocks.push({
    type: "muted",
    text: `賣出的${share}% 是獎金,其餘燒掉;依張數抽一個人。少於 ${config.lottery_min_buyers} 個人買就不開獎、全額退回。`,
  });
  const links = siteLinks(site, [{ path: SITE.play, label: "買彩券" }]);
  if (links.length > 0) blocks.push({ type: "buttons", buttons: links });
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
