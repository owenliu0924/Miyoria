// What she hears of the market (docs/archive/design/v5-play.md §11.4), the way she hears of a card worth a
// word: one short line as a note she may react to in her own words. Names are untrusted. Nothing
// here asks her to treat anyone differently, and the song priority ticket is never mentioned.

import { safeName } from "@miyoria/types";
import type { LotteryWeek } from "./store.js";

export function lotteryNote(w: LotteryWeek, currency: string): string {
  if (w.status === "refunded" || w.winner === null) {
    return `這週的樂透只有 ${w.buyers} 個人買,沒有開獎,錢都退回去了。`;
  }
  return `這週的樂透開獎了:${safeName(w.winner.name)} 抽中,獎金 ${w.prize} ${currency}(一共 ${w.buyers} 個人、${w.tickets} 張)。`;
}
