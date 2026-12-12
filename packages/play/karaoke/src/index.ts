// @miyoria/play/karaoke: what is left of online karaoke, removed 2026-12 (docs/archive/karaoke.md):
// the `karaoke` store plugin over its old tables (`schema.ts`, `migrations.ts`, `store.ts`), so an
// existing database still opens and migrates and people's rows in it can still be seen, exported,
// merged and forgotten. Nothing writes new rows.

export { karaokeSchema } from "./migrations.js";
export { KaraokeStore, karaokeTables } from "./store.js";
