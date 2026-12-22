// The weekly market's states in words, shared by the member page's 樂透 and the admin's 經濟 / 市集.

import type { LotteryResult, LotteryView } from "@miyoria/contracts/api";

export const WEEK_STATE: Record<LotteryView["state"] | LotteryResult["state"], string> = {
  open: "還沒開獎",
  drawing: "開獎中",
  drawn: "開過獎了",
  refunding: "退款中",
  refunded: "已退回",
};
