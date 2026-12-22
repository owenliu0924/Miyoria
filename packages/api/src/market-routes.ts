// The weekly market's routes (docs/archive/design/v5-play.md §11.4), over `MarketKey`:
//
// * Member (`market` group, a session, limited per account): `GET /api/member/market/lottery`,
//   `.../tickets`; `POST /api/member/market/lottery` `{ count }` with an `Idempotency-Key`. The
//   person is the session's; a refusal is its status and sentence, the same as in Discord. Someone
//   she does not know, or blocked, has no ticket, and a purchase answers like the wallet does to a
//   stranger.
// * Admin (`marketAdmin`): `GET /api/market/history`; `POST /api/market/settle` (draws the week now)
//   needs `admin.economy.adjust`, like a hand on someone's coins.
//
// Each Space has its own market (phase 6): every route takes `?space=` (`SpaceQuery`). A member's
// default is their own server (preferring the primary; `memberSpace`: `404` for a server she is
// not in, `403` for one they are not a member of); the owner's is the primary (`adminSpace`).
// Without identity's places there is the one market of before.
//
// Without the `market` module every route is a `503` that names it.

import type { LotteryView, MarketHistory, TicketResult } from "@miyoria/contracts/api";
import { MarketKey, type MarketRefusal, type MarketService } from "@miyoria/play/market";
import { type AccountRef, PlacesKey } from "@miyoria/types";
import { os } from "./contract.js";
import { ApiError } from "./errors.js";
import type { SessionRecord } from "./session.js";
import { adminSpace, memberPerson, memberSpace } from "./space-param.js";
import type { ApiContext, ApiState } from "./state.js";
import { keyOf } from "./wallet.js";

/** The market of `space` (identity's id; `null`: the default one). */
function marketOf(state: ApiState, space: string | null): MarketService {
  const market = state.service(MarketKey, "market module").of(space);
  if (market === null) throw ApiError.notFound("這個伺服器沒有市集");
  return market;
}

/** The market a member route is about: `?space=` checked against their servers. */
async function memberMarket(
  state: ApiState,
  c: ApiContext,
  requested: string | undefined,
): Promise<MarketService> {
  if (state.optional(PlacesKey) === undefined) return marketOf(state, null);
  const space = memberSpace(state, await memberPerson(state, c), requested);
  return marketOf(state, space.id);
}

/** The market an owner's route is about: `?space=`, else the primary. */
function adminMarket(state: ApiState, requested: string | undefined): MarketService {
  if (state.optional(PlacesKey) === undefined) return marketOf(state, null);
  return marketOf(state, adminSpace(state, requested)?.id ?? null);
}

function accountOf(c: ApiContext): AccountRef {
  return (c.get("member") as SessionRecord).account;
}

function refused(r: MarketRefusal): never {
  throw new ApiError(r.status, r.message);
}

export const marketRpc = {
  lottery: os.market.lottery.handler(
    async ({ input, context: { state, c } }): Promise<LotteryView> =>
      (await memberMarket(state, c, input?.query?.space)).lotteryView(accountOf(c)),
  ),
  tickets: os.market.tickets.handler(async ({ input, context: { state, c } }) => ({
    weeks: await (await memberMarket(state, c, input?.query?.space)).myTickets(accountOf(c)),
  })),
  buy: os.market.buy.handler(async ({ input, context: { state, c } }): Promise<TicketResult> => {
    const market = await memberMarket(state, c, input?.query?.space);
    const key = `web:${keyOf(input.headers["idempotency-key"])}`;
    const r = await market.buyTickets(accountOf(c), input.body.count, key);
    if (!r.ok) refused(r);
    return { count: r.count, mine: r.mine, charged: r.charged, balance: r.balance };
  }),
};

export const marketAdminRpc = {
  history: os.marketAdmin.history.handler(
    async ({ input, context: { state } }): Promise<MarketHistory> =>
      adminMarket(state, input?.query?.space).history(),
  ),
  settle: os.marketAdmin.settle.handler(async ({ input, context: { state } }) => {
    const r = await adminMarket(state, input?.query?.space).drawNow();
    if (!r.ok) refused(r);
    return { ok: true as const };
  }),
};
