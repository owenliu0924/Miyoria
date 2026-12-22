// @miyoria/play/exchange: what is left of the deep-sea exchange, removed 2026-12
// (docs/archive/design/exchange.md is its design): the `exchange` store plugin over its old tables
// (`schema.ts`, `migrations.ts`, `store.ts`), so an existing database still opens and migrates
// (version 5 gave every member back, at cost, what they still had in it) and people's rows in it
// can still be seen, exported and merged. Nothing writes new rows.

export { exchangeSchema } from "./migrations.js";
export { ExchangeStore, exchangeTables } from "./store.js";
