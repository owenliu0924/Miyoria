// The weekly market's record on the event log (docs/archive/design/v5-play.md §11.4): a lottery week that
// was drawn (the pot, the prize, what was burned and who won, or that too few bought and everyone
// was refunded) is one `market.lottery_drawn`, appended in the transaction that records it. A
// money record: the owner's scope, kept like the ledger. Who bought is in the market's own tables;
// the coins are `economy.posted`.

import { z } from "zod";
import { defineEvent } from "./registry.js";

/** A `market.lottery_drawn` payload. */
export const LotteryDrawnSchema = z
  .object({
    /** The local day number it was drawn on. */
    week: z.number().int(),
    tickets: z.number().int().nonnegative(),
    buyers: z.number().int().nonnegative(),
    /** Every coin paid for the week's tickets. */
    pot: z.number().int().nonnegative(),
    prize: z.number().int().nonnegative(),
    burned: z.number().int().nonnegative(),
    /** The winner's person; `null` when it was refunded. */
    winner: z.string().nullable(),
    /** Too few bought: no draw, every ticket refunded. */
    refunded: z.boolean(),
  })
  .meta({ id: "EventsLotteryDrawn" });
export type LotteryDrawnData = z.output<typeof LotteryDrawnSchema>;

/** A lottery week drawn (or refunded). */
export const LotteryDrawn = defineEvent({
  type: "market.lottery_drawn",
  v: 1,
  data: LotteryDrawnSchema,
  scope: "owner",
  tier: "keep",
});

/** The market's log type. */
export const MARKET_EVENTS = [LotteryDrawn] as const;
