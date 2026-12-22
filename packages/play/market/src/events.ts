// The market's event on the event log (`LotteryDrawn` of `@miyoria/contracts/events`), appended in
// the transaction that records it (`store.ts`). Its scope (the owner's) and tier (kept) are the
// definition's.

import { LotteryDrawn, type LotteryDrawnData } from "@miyoria/contracts/events";
import type { EventWrite } from "@miyoria/store";
import { newId, type Timestamp } from "@miyoria/types";

/** What the market writes to the log as (the module's id). */
export const MARKET_SOURCE = "market";

export type { LotteryDrawnData };

export function lotteryDrawnWrite(data: LotteryDrawnData, at: Timestamp): EventWrite {
  return {
    draft: {
      id: newId(),
      at,
      type: LotteryDrawn.type,
      v: LotteryDrawn.v,
      person_id: data.winner,
      data,
    },
    source: MARKET_SOURCE,
  };
}
