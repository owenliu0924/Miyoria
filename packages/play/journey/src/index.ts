// `@miyoria/play/journey`: her world, one snowfield for everybody, which she walks when she is free.
//
// - `world.ts`: what there is: the things on the way north.
// - `walk.ts`: where she is, as pure functions of the stored walk and the time.
// - `schema.ts`, `migrations.ts`, `store.ts`: the `journey` store plugin.
// - `service.ts`: `JourneyService` (`JourneyKey`): carrying her on, her choices, her words, and what
//   she has with her of the things in her house (`HouseKey`).
// - `writer.ts`: the port her words come through (`JourneyWriterKey`, the api's to provide);
//   `check.ts`: what such a line may hold.
// - `prompt.ts`, `tool.ts`: what she knows of it in a conversation, her tool, and the post.
// - `config.ts`, `module.ts`: `[modules.journey]` and module `journey`.

export { type Allowed, worldProblems } from "./check.js";
export { type JourneyConfig, JourneyConfigSchema } from "./config.js";
export { journeySchema } from "./migrations.js";
export {
  busyOf,
  JOURNEY_REF,
  JourneyKey,
  JourneyModule,
  lifeLine,
  THINK_EVERY_MS,
  WALK_EVERY_MS,
} from "./module.js";
export { JourneyPrompt } from "./prompt.js";
export {
  type Found,
  JourneyService,
  type JourneyServiceOptions,
  type JourneyView,
} from "./service.js";
export { JourneyStore, journeyTables } from "./store.js";
export { GO_TOOL, goCapability, POST_CAPABILITY, postCapability } from "./tool.js";
export { advance, atHome, position, setOut, turnBack, type Walk, type WalkRules } from "./walk.js";
export { FINDS, type Find, findOf } from "./world.js";
export {
  type Choice,
  type JourneyWriter,
  JourneyWriterKey,
  type Told,
} from "./writer.js";
