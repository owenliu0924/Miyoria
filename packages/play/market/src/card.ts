// The market's card on the panel's system page (docs/archive/design/v5-settings.md §3.2): the week's
// lottery, from the same view the commands and the routes read: the pot, the buyers and the tickets
// sold, and the draw as what comes next.

import type { ModuleCard } from "@miyoria/runtime/kernel";
import type { LotteryView } from "./service.js";

/** The card for `lottery` as it is at `now` (epoch ms). */
export function marketCard(lottery: LotteryView, now: number): ModuleCard {
  if (!lottery.running) return { facts: [] };
  const due = lottery.state === "open" && Date.parse(lottery.draw_at) > now;
  return {
    facts: [
      { label: "樂透獎池", value: lottery.pot, unit: lottery.currency },
      { label: "樂透人數", value: lottery.buyers, unit: "人" },
      { label: "樂透賣出", value: lottery.tickets, unit: "張" },
    ],
    ...(due ? { next: { label: "開獎", at: lottery.draw_at } } : {}),
  };
}
