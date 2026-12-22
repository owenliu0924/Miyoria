// What a model call costs in USD, for a run's own budget (`RunLimits.usd`, a helper job's). What she
// spends in all is bounded by the router's daily budget (`[llm.budget] daily_usd`).

import { callCost, type Pricing, type Usage } from "@miyoria/llm/llm";

/** What a million tokens of a model with no price in `[llm.pricing]` count as (USD). */
export const UNPRICED_USD_PER_MTOK = 1;

/** The cost of one call from the router's price table, or `null` when `model` has no price. */
export function stepCost(
  prices: Record<string, Pricing> | undefined,
  model: string | null,
  usage: Usage,
): number | null {
  const price = model === null ? undefined : prices?.[model];
  return price === undefined ? null : callCost(price, usage);
}

/** The cost of a call in USD: its price, or its tokens at `UNPRICED_USD_PER_MTOK`. */
export function chargeOf(
  cost: number | null,
  usage: Pick<Usage, "prompt_tokens" | "completion_tokens">,
): number {
  if (cost !== null) return Math.max(0, cost);
  const tokens = usage.prompt_tokens + usage.completion_tokens;
  return Math.max(0, (tokens * UNPRICED_USD_PER_MTOK) / 1_000_000);
}
