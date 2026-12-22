// The stage and the live page (docs/archive/design/v5-contracts.md §3, K12a): what the Stage node reports
// about VTube Studio and OBS, its errors and saved highlights, and a touch on her picture. Each
// type is the bus topic it is published on, and its payload is that event's data.
//
// Tiers (v5-data §2.5): the status and a touch are ticks of the stage (`ambient`, folded into
// daily counts after 14 days); an error and a saved clip are kept 90 days (`short`). The Stage
// node's status, errors and file paths are for the owner (`owner`). A touch is drawn on the public
// stage and says where and on what, never who (`public`). How a danmaku line ended on the overlay
// is a tick too (`ambient`), for the owner: the money it settles is in the ledger.

import { z } from "zod";
import { defineEvent } from "./registry.js";

/** What the Stage node reports. */
const StageStatusConnectedSchema = z.object({
  connected: z.literal(true),
  /** Connected and authenticated to VTube Studio. */
  vts: z.boolean(),
  /** Connected to OBS. */
  obs: z.boolean(),
  /** Current OBS program scene. */
  scene: z.string().nullable(),
  /** OBS is streaming. */
  streaming: z.boolean(),
  /** OBS scene names, top of OBS's scene list first. */
  scenes: z.array(z.string()),
  /** Hotkey names of the model loaded in VTube Studio. */
  hotkeys: z.array(z.string()),
  /** URL of the node's overlay page (an OBS browser source), if it serves one. */
  overlay_url: z.string().nullable(),
  /** OBS's current scene collection, as the node last read it. */
  obs_collection: z.string().nullable(),
  /** Something about OBS the owner should fix (OBS is not on Miyoria's scene collection). */
  obs_warning: z.string().nullable(),
});

/** The Stage node connected or reported a change, or went away (`connected: false`): `stage.status`. */
export const StageStatusSchema = z
  .discriminatedUnion("connected", [
    StageStatusConnectedSchema,
    z.object({ connected: z.literal(false) }),
  ])
  .meta({ id: "EventsStageStatus" });
export type StageStatusData = z.output<typeof StageStatusSchema>;

/** The Stage node reported an error: `stage.error`. */
export const StageErrorSchema = z.object({ message: z.string() }).meta({ id: "EventsStageError" });
export type StageErrorData = z.output<typeof StageErrorSchema>;

/** A highlight was saved: `stage.clip`. `path` is the file OBS wrote on the streaming PC. */
export const StageClipSchema = z
  .object({ reason: z.string(), path: z.string() })
  .meta({ id: "EventsStageClip" });
export type StageClipData = z.output<typeof StageClipSchema>;

/**
 * How a danmaku line (`economy.danmaku`, by its `id`) ended on the stage: `stage.danmaku`. Every
 * outcome but `shown` means nobody saw it (the economy gives its price back).
 */
export const StageDanmakuSchema = z
  .object({
    id: z.string(),
    outcome: z.enum(["shown", "no_overlay", "queue_full", "too_late", "cleared", "lost"]),
  })
  .meta({ id: "EventsStageDanmaku" });
export type StageDanmakuData = z.output<typeof StageDanmakuSchema>;

/** What a touch landed on, judged from where it fell on the video frame. */
export const LivePartSchema = z
  .enum(["head", "face", "body", "screen"])
  .meta({ id: "EventsLivePart" });

/** One accepted touch from the picture: `live.touch`. `x` and `y` are 0..1, origin top-left. */
export const LiveTouchSchema = z
  .object({ x: z.number(), y: z.number(), part: LivePartSchema })
  .meta({ id: "EventsLiveTouch" });
export type LiveTouchData = z.output<typeof LiveTouchSchema>;

/** Longest id, name and line of `live.chat`, in characters. */
export const LIVE_CHAT_ID_MAX = 64;
export const LIVE_CHAT_NAME_MAX = 32;
export const LIVE_CHAT_TEXT_MAX = 120;

/**
 * Something said to her in a listed channel, as the stream's chat may show it: `live.chat`. Already
 * screened, without mentions or links.
 */
export const LiveChatSchema = z
  .object({
    id: z.string().min(1).max(LIVE_CHAT_ID_MAX),
    /** Display name of who said it (untrusted). */
    name: z.string().min(1).max(LIVE_CHAT_NAME_MAX),
    text: z.string().min(1).max(LIVE_CHAT_TEXT_MAX),
    via: z.enum(["text", "voice"]),
  })
  .meta({ id: "EventsLiveChat" });
export type LiveChatData = z.output<typeof LiveChatSchema>;

/** The chat line she is answering: `live.chat.focus`. `null`: none of the lines shown. */
export const LiveChatFocusSchema = z
  .object({ id: z.string().min(1).max(LIVE_CHAT_ID_MAX).nullable() })
  .meta({ id: "EventsLiveChatFocus" });
export type LiveChatFocusData = z.output<typeof LiveChatFocusSchema>;

export const StageStatus = defineEvent({
  type: "stage.status",
  v: 1,
  data: StageStatusSchema,
  scope: "owner",
  tier: "ambient",
});

export const StageError = defineEvent({
  type: "stage.error",
  v: 1,
  data: StageErrorSchema,
  scope: "owner",
  tier: "short",
});

export const StageClip = defineEvent({
  type: "stage.clip",
  v: 1,
  data: StageClipSchema,
  scope: "owner",
  tier: "short",
});

export const LiveTouch = defineEvent({
  type: "live.touch",
  v: 1,
  data: LiveTouchSchema,
  scope: "public",
  tier: "ambient",
});

export const LiveChat = defineEvent({
  type: "live.chat",
  v: 1,
  data: LiveChatSchema,
  scope: "public",
  tier: "ambient",
});

export const LiveChatFocus = defineEvent({
  type: "live.chat.focus",
  v: 1,
  data: LiveChatFocusSchema,
  scope: "public",
  tier: "ambient",
});

export const StageDanmaku = defineEvent({
  type: "stage.danmaku",
  v: 1,
  data: StageDanmakuSchema,
  scope: "owner",
  tier: "ambient",
});

/** Every stage and live type. */
/** Longest title in `game.status`, in characters. */
export const GAME_TITLE_MAX = 80;

/** How the game she is playing goes. */
export const GamePlaySchema = z
  .object({
    /** The map (from a map mirror: untrusted). */
    title: z.string().min(1).max(GAME_TITLE_MAX),
    /** `loading`: the game or the map is on its way. */
    phase: z.enum(["loading", "playing"]),
    stars: z.number().nonnegative().nullable(),
    elapsed_ms: z.number().nonnegative(),
    duration_ms: z.number().positive().nullable(),
    /** 0..1; `null` before the first hit. */
    accuracy: z.number().min(0).max(1).nullable(),
    combo: z.number().int().nonnegative(),
    max_combo: z.number().int().nonnegative(),
    miss: z.number().int().nonnegative(),
  })
  .meta({ id: "EventsGamePlay" });
export type GamePlayData = z.output<typeof GamePlaySchema>;

/** The game she plays, about once a second while she does: `game.status`. `play` `null`: she stopped. */
export const GameStatusSchema = z
  .object({ game: z.enum(["osu"]), play: GamePlaySchema.nullable() })
  .meta({ id: "EventsGameStatus" });
export type GameStatusData = z.output<typeof GameStatusSchema>;

export const GameStatus = defineEvent({
  type: "game.status",
  v: 1,
  data: GameStatusSchema,
  scope: "public",
  tier: "ambient",
});

export const STAGE_EVENTS = [
  StageStatus,
  StageError,
  StageClip,
  LiveTouch,
  LiveChat,
  LiveChatFocus,
  GameStatus,
  StageDanmaku,
] as const;
