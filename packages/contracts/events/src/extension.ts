// The open namespace of the bus (docs/archive/design/v5-contracts.md §3, K12a): whatever an extension
// publishes on its own topics, `ext.<id>.…`. It is a family (`ext.**`): the topic is built from
// parts, and the extension host publishes it with the payload the extension sent, parsed as JSON.
// `ext.<id>.task.*` are task events and belong to `**.task.*` (`task.ts`). (The other one, a game
// adapter's `game.<id>.<kind>`, went with the games in 2026-12: docs/archive/games.md.)
//
// Tier (v5-data §2.5): an extension's events are its own: kept 90 days (`short`). No default
// scope: the session decides.

import { JsonValueSchema } from "../../wire/src/index.js";
import { defineEvent } from "./registry.js";

/** An extension's own event: any JSON value the extension sent. */
export const ExtensionEvent = defineEvent({
  type: "ext.**",
  v: 1,
  data: JsonValueSchema,
  tier: "short",
});

/** The open namespace. */
export const EXTENSION_EVENTS = [ExtensionEvent] as const;
