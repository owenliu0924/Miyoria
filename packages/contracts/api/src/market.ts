// The weekly market (docs/archive/design/v5-play.md §11.4): the lottery as a member sees it (the pot so far
// and their own tickets) and buying tickets, and the owner's side: draw now, history. Without the
// `market` module these are a `503` that names it. Nobody else's tickets are shown before a draw.
//
// Every route is about one Space's market (`?space=`, `SpaceQuery`): a member's own server by
// default (preferring the primary), the primary on the owner's side.

import { z } from "zod";
import { IdempotencyHeaders, route } from "./route.js";
import { SpaceQuery } from "./shared.js";

/** The node of the owner's hand on the market (the same as on someone's coins). */
const NODE_MARKET = "admin.economy.adjust";

const WeekStatus = z.enum(["open", "drawing", "drawn", "refunding", "refunded"]);

/** A week that was drawn (or refunded). */
export const LotteryResultSchema = z
  .object({
    week: z.number().int(),
    state: z.enum(["drawn", "refunded"]),
    drawn_at: z.string().nullable(),
    tickets: z.number().int(),
    buyers: z.number().int(),
    pot: z.number().int(),
    prize: z.number().int(),
    burned: z.number().int(),
    /** The winner's display name; null when refunded. */
    winner: z.string().nullable(),
  })
  .meta({ id: "ApiLotteryResult" });
export type LotteryResult = z.output<typeof LotteryResultSchema>;

/** `GET /api/member/market/lottery`. */
export const LotteryViewSchema = z
  .object({
    currency: z.string(),
    running: z.boolean(),
    price: z.number().int(),
    per_person: z.number().int(),
    min_buyers: z.number().int(),
    prize_share: z.number(),
    week: z.number().int(),
    state: WeekStatus,
    draw_at: z.string(),
    tickets: z.number().int(),
    buyers: z.number().int(),
    pot: z.number().int(),
    mine: z.object({ tickets: z.number().int() }).nullable(),
    last: LotteryResultSchema.nullable(),
  })
  .meta({ id: "ApiLotteryView" });
export type LotteryView = z.output<typeof LotteryViewSchema>;

/** `GET /api/member/market/tickets`: the weeks they bought tickets in, newest first. */
export const MyTicketsSchema = z
  .object({
    weeks: z.array(
      z.object({
        week: z.number().int(),
        draw_at: z.string(),
        tickets: z.number().int(),
        paid: z.number().int(),
        state: WeekStatus,
        won: z.boolean(),
        prize: z.number().int(),
      }),
    ),
  })
  .meta({ id: "ApiMyTickets" });
export type MyTickets = z.output<typeof MyTicketsSchema>;

/** Body of `POST /api/member/market/lottery`. */
export const TicketRequestSchema = z
  .strictObject({ count: z.number().int().positive() })
  .meta({ id: "ApiTicketRequest" });
export type TicketRequest = z.input<typeof TicketRequestSchema>;

export const TicketResultSchema = z
  .object({
    count: z.number().int(),
    /** Their tickets this week now. */
    mine: z.number().int(),
    charged: z.number().int(),
    balance: z.number().nullable(),
  })
  .meta({ id: "ApiTicketResult" });
export type TicketResult = z.output<typeof TicketResultSchema>;

/** `GET /api/market/history`: the lottery weeks drawn, newest first. */
export const MarketHistorySchema = z
  .object({
    weeks: z.array(LotteryResultSchema),
  })
  .meta({ id: "ApiMarketHistory" });
export type MarketHistory = z.output<typeof MarketHistorySchema>;

const member = () => route.meta({ audience: "member", permission: null, limited: true });

/** The member's side: needs a session (by cookie), limited per account. */
export const market = {
  lottery: member()
    .route({ method: "GET", path: "/api/member/market/lottery" })
    .input(z.object({ query: SpaceQuery }).optional())
    .output(LotteryViewSchema),
  tickets: member()
    .route({ method: "GET", path: "/api/member/market/tickets" })
    .input(z.object({ query: SpaceQuery }).optional())
    .output(MyTicketsSchema),
  /** Tickets of this week; the same `Idempotency-Key` is the same purchase. */
  buy: member()
    .route({ method: "POST", path: "/api/member/market/lottery" })
    .input(
      z.object({
        query: SpaceQuery.optional(),
        headers: IdempotencyHeaders,
        body: TicketRequestSchema,
      }),
    )
    .output(TicketResultSchema),
};

/** The owner's side. */
export const marketAdmin = {
  history: route
    .meta({ audience: "admin", permission: null })
    .route({ method: "GET", path: "/api/market/history" })
    .input(z.object({ query: SpaceQuery }).optional())
    .output(MarketHistorySchema),
  /** Draws this week's lottery now; `409` when it is not being sold. */
  settle: route
    .meta({ audience: "admin", permission: NODE_MARKET })
    .route({ method: "POST", path: "/api/market/settle" })
    .input(z.object({ query: SpaceQuery }).optional())
    .output(z.object({ ok: z.literal(true) })),
};
