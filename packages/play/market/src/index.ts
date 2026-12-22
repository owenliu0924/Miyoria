// @miyoria/play/market: the weekly market (docs/archive/design/v5-play.md §4.5, §11.4).
//
// - `config.ts`: `[modules.market]` (the song priority ticket, the lottery).
// - `time.ts`: her local days and weeks, when the lottery is drawn.
// - `schema.ts`, `migrations.ts`, `store.ts`: the `market` store plugin (`market_lots`,
//   `market_bids`, `market_lottery_draws`, `market_lottery_tickets`, `market_song_tickets`; the
//   legacy `market_lottery_weeks`, and the removed auction's lots and bids), each Space's rows, and its events (`events.ts`);
//   `retireMarketSql` gives every hold and open ticket back when it is removed.
// - `markets.ts`: `Markets` (`MarketKey`): one market per Space, and the song priority ticket.
// - `service.ts`: `MarketService`: lottery tickets and the draw, the song priority ticket
//   (`SongPriorityKey`), the views and the owner's controls.
// - `notices.ts`, `commands.ts`: the neutral cards it posts and `/me lottery`, `/game lottery`.
// - `pictures.ts`: their `lottery` picture (`PicturesKey`), best-effort above the text.
// - `notes.ts`: what she hears of a draw.
// - `module.ts`: module `market` and `MarketKey`; `card.ts`: its card on the panel.

export { marketCard } from "./card.js";
export { registerCommands, unregisterCommands } from "./commands.js";
export {
  type MarketConfig,
  MarketConfigSchema,
  marketConfig,
} from "./config.js";
export { MARKET_SOURCE } from "./events.js";
export {
  MarketRegistry,
  type MarketRegistryOptions,
  type Markets,
  type SharedMarketDeps,
} from "./markets.js";
export { marketSchema, retireMarketSql } from "./migrations.js";
export { MarketKey, MarketModule, type MarketModuleOptions, TICK_MS } from "./module.js";
export {
  BUY_COUNTS,
  lotteryNotice,
  lotteryResultNotice,
  ROUTES,
} from "./notices.js";
export {
  drawPicture,
  drawPictureData,
  lotteryPictureData,
  PICTURE_TIMEOUT_MS,
  withPicture,
} from "./pictures.js";
export {
  type BuyResult,
  type LotteryView,
  type MarketDeps,
  type MarketHistory,
  type MarketRefusal,
  MarketService,
  type MyTickets,
  STALE_MS,
} from "./service.js";
export {
  type LotteryWeek,
  MarketStore,
  marketTables,
  type Ticket,
} from "./store.js";
export { lastSlot, localDay, nextSlot, weekdayOf } from "./time.js";
