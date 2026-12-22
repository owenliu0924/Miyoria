// The overlay feed: message parsing and the reducer that folds messages into display state.
// Everything here is pure (no DOM, no timers), so it is unit tested.
//
// Wire format (the contract is `@miyoria/contracts/overlay`):
//   {"type":"subtitle","turn":"…","text":"…","final":bool}
//   {"type":"emotion","name":"happy","intensity":0..1}
//   {"type":"speaking","state":"started"|"stopped"}
//   {"type":"status","core":bool,"vts":bool,"obs":bool,"scene":"…"|null,"streaming":bool}
//   {"type":"levels","rms":0..1,"bands":[…]?}   her voice level, once per avatar frame (~60/s)
//   {"type":"notice","text":"準備歌曲中…"}       a status line; "" clears it (older Cores)
//   {"type":"activity","kind":"thinking"|"synthesizing"|"tool"|"song_prepare"|"singing"|null,
//    "label":"…","detail":"…"|null,"progress":0..1|null,"elapsed_ms":n|null,"duration_ms":n|null,
//    "secondary":{"label":"…","detail":"…"|null,"progress":0..1|null}?}
//                                               what she is doing; kind null hides it; `secondary`:
//                                               a song being prepared beside the main line
//   {"type":"gift","text":"Owen 餵了她一碗白飯"}  the gift line (the Stage merges gifts); "" hides it
//   {"type":"screen","name":"Owen","text":"加油","price":30?}
//                                               a paid message; not merged, queued here
//   {"type":"chat","id":"…","name":"Mia","text":"…","via":"text"|"voice"}
//                                               what someone said to her (src/chat.ts)
//   {"type":"game","play":{…}|null}            how the game she plays goes
//   {"type":"chat_focus","id":"…"|null}         the chat line she is answering
//   {"type":"touch","x":0..1,"y":0..1,"part":"head"|"face"|"body"|"screen"}
//                                               a viewer touched the stream; drawn at (x·W, y·H), not kept in state
//   {"type":"danmaku","id":"…","name":"Owen"|null,"text":"…","max_on_screen":n,"queue_max":n,"max_wait_ms":n}
//                                               a paid line that crosses the screen (src/danmaku.ts); the page answers it
//   {"type":"danmaku_clear"}                    every danmaku line off the screen, the waiting ones dropped

import type { OverlayMessage } from "@miyoria/contracts/overlay";
import { parseTouch } from "./touch.js";
import { MAX_BANDS } from "./wave.js";

// The frames Core sends are written once, in `@miyoria/contracts/overlay`. This page takes that
// contract as types only (`import type`: no schema library reaches the bundle) and keeps its own
// hand-written parser, which is checked against it below: a message added to or removed from the
// contract, or a field of one changed, stops this file from compiling until the parser follows.

export interface Subtitle {
  turn: string;
  text: string;
  final: boolean;
}

export interface Emotion {
  name: string;
  /** 0..1 */
  intensity: number;
}

/** One frame of the contract, by its `type`. */
type Wire<K extends OverlayMessage["type"]> = Extract<OverlayMessage, { type: K }>;

/** The overlay's own view of a `status` frame: the contract's fields without `type` (the flags are never missing here). */
export type Status = Omit<Wire<"status">, "type">;

/**
 * What she is doing, for the activity capsule. `progress` null = indeterminate; a song being sung
 * has `elapsedMs` (into the song when the message was sent) and `durationMs` instead, and its
 * progress runs on the overlay's clock.
 */
export interface Activity {
  /** `thinking`, `synthesizing`, `song_prepare`, `singing` (others are shown as indeterminate). */
  kind: string;
  label: string;
  /** The song it is about, if any. */
  detail: string | null;
  progress: number | null;
  elapsedMs: number | null;
  durationMs: number | null;
  /** A song being prepared beside the main line (a small second indicator), or `null`. */
  secondary?: ActivitySide | null;
}

/** What happens beside the main line: its label, the song and one overall progress (`null`: waiting). */
export interface ActivitySide {
  label: string;
  detail: string | null;
  progress: number | null;
}

/** A paid message waiting for, or on, the screen. */
export interface ScreenCard {
  /** Counts up per card; a repeated message is still a new card. */
  id: number;
  /** Who paid. */
  name: string;
  text: string;
}

export interface OverlayState {
  /** The WebSocket to the Stage is up. */
  connected: boolean;
  /** Her voice is playing right now. */
  speaking: boolean;
  /** Bumped on every accepted subtitle message; lets the view tell "same text again" from "nothing new". */
  subtitleSeq: number;
  /** null = nothing to show (never received, or cleared by an empty final). */
  subtitle: Subtitle | null;
  emotion: Emotion | null;
  status: Status | null;
  /** A status line such as 「準備歌曲中…」 from an older Core, or null. Shown in the activity capsule when there is no activity. */
  notice: string | null;
  activity: Activity | null;
  /** The gift line, or null. */
  gift: string | null;
  /** Screen cards in order; the first one is on the screen (or about to be), the rest wait. */
  screens: ScreenCard[];
  /** The id the next card gets. */
  screenSeq: number;
}

/**
 * What the parser gives the rest of the overlay for each contract message, keyed by the
 * contract's `type` tags (a tag missing here, or one the contract no longer has, is a compile
 * error). Messages the page uses as they are come from the contract itself; the three it
 * re-shapes take the contract's frame as input and give the overlay's own view type:
 * - `status`: the flags go under `status`;
 * - `activity`: snake_case fields become the camelCase `Activity`, `null` hides the capsule;
 * - `gift`: an empty line becomes `null`;
 * - `levels`: absent or unusable `bands` become `null`.
 * `touch` is the contract's frame too (the local `Touch` is checked against it in `parseTouch`).
 */
interface Parsed {
  subtitle: Wire<"subtitle">;
  emotion: Wire<"emotion">;
  speaking: Wire<"speaking">;
  status: { type: "status"; status: Status };
  /** High-rate audio level: drawn by the waveform, never part of the reduced state. */
  levels: Omit<Wire<"levels">, "bands"> & { bands: number[] | null };
  notice: Wire<"notice">;
  /** `null` hides the activity capsule. */
  activity: { type: "activity"; activity: Activity | null };
  /** The gift line (already merged by the Stage); `null` hides it. */
  gift: { type: "gift"; text: string | null };
  /** A paid message; the reducer queues it. */
  screen: Wire<"screen">;
  /** A line of the chat (src/chat.ts), never part of the reduced state. */
  chat: Wire<"chat">;
  /** The chat line she is answering. */
  chat_focus: Wire<"chat_focus">;
  /** How her game goes (src/game-view.ts); `null`: she stopped. */
  game: Wire<"game">;
  /** A viewer's touch on the picture: drawn once by the view, never part of the reduced state. */
  touch: Wire<"touch">;
  /** A paid line for the danmaku layer (src/danmaku.ts), never part of the reduced state. */
  danmaku: Wire<"danmaku">;
  /** Every danmaku line off the screen. */
  danmaku_clear: Wire<"danmaku_clear">;
}

export type FeedMessage = Parsed[keyof Parsed];

/**
 * Everything the reducer accepts: feed messages, the connection state (reported by the transport)
 * and `screen_done` (from the view: the card with this id has been shown long enough).
 */
export type Action = FeedMessage | { type: "connection"; connected: boolean } | { type: "screen_done"; id: number };

/** Cards on the screen plus waiting; past this the oldest waiting one is dropped. */
export const MAX_SCREEN_CARDS = 5;
const MAX_NAME = 32;
const MAX_SCREEN_TEXT = 200;
const MAX_DANMAKU_ID = 64;
const MAX_DANMAKU_TEXT = 100;
const MAX_TEXT = 2000;
const MAX_TITLE = 160;
const MAX_LABEL = 40;
const MAX_DAY_MS = 86_400_000;

export function initialState(): OverlayState {
  return {
    connected: false,
    speaking: false,
    subtitleSeq: 0,
    subtitle: null,
    emotion: null,
    status: null,
    notice: null,
    activity: null,
    gift: null,
    screens: [],
    screenSeq: 0,
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

function nonEmpty(v: unknown): string | null {
  const s = str(v)?.trim();
  return s ? s : null;
}

/** A finite number in [min, max], else null. */
function within(v: unknown, min: number, max: number): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null;
}

function clamp01(n: number): number {
  return n < 0 ? 0 : Math.min(n, 1);
}

type Raw = Record<string, unknown>;

/**
 * One parser per message of the contract. Typed as a mapped type over the contract's `type`
 * tags, so the table must be complete, and each parser's result must fit `Parsed`.
 */
const PARSERS: { [K in OverlayMessage["type"]]: (raw: Raw) => Parsed[K] | null } = {
  subtitle(raw) {
    const body = str(raw.text);
    if (body === null) return null;
    const turn = typeof raw.turn === "string" || typeof raw.turn === "number" ? String(raw.turn) : "";
    return { type: "subtitle", turn, text: body.slice(0, MAX_TEXT), final: raw.final === true };
  },
  emotion(raw) {
    const name = nonEmpty(raw.name);
    if (!name) return null;
    const i = raw.intensity;
    return {
      type: "emotion",
      name: name.toLowerCase().slice(0, 32),
      intensity: typeof i === "number" && Number.isFinite(i) ? clamp01(i) : 1,
    };
  },
  speaking(raw) {
    const state = raw.state;
    return state === "started" || state === "stopped" ? { type: "speaking", state } : null;
  },
  status(raw) {
    return {
      type: "status",
      status: {
        core: raw.core === true,
        vts: raw.vts === true,
        obs: raw.obs === true,
        scene: nonEmpty(raw.scene),
        streaming: raw.streaming === true,
      },
    };
  },
  levels(raw) {
    const rms = raw.rms;
    if (typeof rms !== "number" || !Number.isFinite(rms)) return null;
    const b = raw.bands;
    const bands =
      Array.isArray(b) && b.length > 0 && b.length <= MAX_BANDS && b.every((x) => typeof x === "number" && Number.isFinite(x))
        ? (b as number[]).map((x) => Math.max(x, 0))
        : null;
    return { type: "levels", rms: clamp01(rms), bands };
  },
  notice(raw) {
    const body = str(raw.text);
    return body === null ? null : { type: "notice", text: body.trim().slice(0, MAX_TITLE) };
  },
  activity: parseActivity,
  gift(raw) {
    const body = nonEmpty(raw.text);
    return { type: "gift", text: body ? body.slice(0, MAX_TITLE) : null };
  },
  screen(raw) {
    const name = nonEmpty(raw.name);
    const text = nonEmpty(raw.text);
    if (!name || !text) return null;
    return {
      type: "screen",
      name: name.slice(0, MAX_NAME),
      text: text.slice(0, MAX_SCREEN_TEXT),
      ...(typeof raw.price === "number" && raw.price > 0 && Number.isFinite(raw.price) ? { price: raw.price } : {}),
    };
  },
  chat(raw) {
    const id = nonEmpty(raw.id);
    const name = nonEmpty(raw.name);
    const text = nonEmpty(raw.text);
    if (!id || !name || !text) return null;
    return {
      type: "chat",
      id,
      name: name.slice(0, MAX_NAME),
      text: text.slice(0, MAX_SCREEN_TEXT),
      via: raw.via === "voice" ? "voice" : "text",
    };
  },
  chat_focus(raw) {
    return { type: "chat_focus", id: nonEmpty(raw.id) };
  },
  game: parseGame,
  touch(raw) {
    const touch = parseTouch(raw);
    return touch === null ? null : { type: "touch", ...touch };
  },
  danmaku: parseDanmaku,
  danmaku_clear() {
    return { type: "danmaku_clear" };
  },
};

/**
 * `danmaku` frame. A line without a usable id or text cannot be shown or answered: null. The
 * limits are clamped to the contract's ranges (a number that is not one falls back to the usual
 * setting), so a line with an odd limit is still shown and answered rather than lost.
 */
function parseDanmaku(raw: Raw): Parsed["danmaku"] | null {
  const id = str(raw.id);
  const text = nonEmpty(raw.text);
  if (!id || id.length > MAX_DANMAKU_ID || !text) return null;
  const limit = (v: unknown, fallback: number, min: number, max: number): number =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(Math.max(Math.floor(v), min), max) : fallback;
  return {
    type: "danmaku",
    id,
    name: nonEmpty(raw.name)?.slice(0, MAX_NAME) ?? null,
    text: text.slice(0, MAX_DANMAKU_TEXT),
    max_on_screen: limit(raw.max_on_screen, 12, 1, 50),
    queue_max: limit(raw.queue_max, 20, 0, 200),
    max_wait_ms: limit(raw.max_wait_ms, 30_000, 0, 600_000),
  };
}

/** Parses one text frame. Unknown or malformed frames give null (the overlay must never throw on the feed). */
export function parseMessage(text: string): FeedMessage | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(raw)) return null;
  const type = raw.type;
  if (typeof type !== "string" || !Object.hasOwn(PARSERS, type)) return null;
  return (PARSERS[type as OverlayMessage["type"]] as (raw: Raw) => FeedMessage | null)(raw);
}

/** `game` frame; numbers that make no sense fall back to nothing shown for them. */
function parseGame(raw: Raw): Parsed["game"] | null {
  if (raw.play === null) return { type: "game", play: null };
  if (!isRecord(raw.play)) return null;
  const p = raw.play;
  const title = nonEmpty(p.title);
  if (!title) return null;
  const count = (v: unknown): number => within(v, 0, 1e6) ?? 0;
  return {
    type: "game",
    play: {
      title: title.slice(0, MAX_TITLE),
      phase: p.phase === "loading" ? "loading" : "playing",
      stars: within(p.stars, 0, 99),
      elapsed_ms: within(p.elapsed_ms, 0, MAX_DAY_MS) ?? 0,
      duration_ms: within(p.duration_ms, 1, MAX_DAY_MS),
      accuracy: within(p.accuracy, 0, 1),
      combo: count(p.combo),
      max_combo: count(p.max_combo),
      miss: count(p.miss),
    },
  };
}

/** `activity` frame (contract) in, the overlay's `Activity` (camelCase) out. */
function parseActivity(raw: Raw): Parsed["activity"] | null {
  if (raw.kind === null) return { type: "activity", activity: null };
  const kind = str(raw.kind);
  if (kind === null || !/^[a-z_]{1,32}$/.test(kind)) return null;
  const label = nonEmpty(raw.label);
  // Nothing to say: same as hidden.
  if (!label) return { type: "activity", activity: null };
  const progress = typeof raw.progress === "number" && Number.isFinite(raw.progress) ? clamp01(raw.progress) : null;
  const durationMs = within(raw.duration_ms, 1, MAX_DAY_MS);
  return {
    type: "activity",
    activity: {
      kind,
      label: label.slice(0, MAX_LABEL),
      detail: nonEmpty(raw.detail)?.slice(0, MAX_TITLE) ?? null,
      progress,
      elapsedMs: durationMs === null ? null : (within(raw.elapsed_ms, 0, MAX_DAY_MS) ?? 0),
      durationMs,
      ...sideOf(raw.secondary),
    },
  };
}

function sideOf(v: unknown): { secondary: ActivitySide } | null {
  const side = parseSide(v);
  return side === null ? null : { secondary: side };
}

/** The `secondary` of an `activity` frame; anything unusable is no secondary line. */
function parseSide(v: unknown): ActivitySide | null {
  if (v === null || typeof v !== "object") return null;
  const side = v as Raw;
  const label = nonEmpty(side.label);
  if (!label) return null;
  const progress =
    typeof side.progress === "number" && Number.isFinite(side.progress) ? clamp01(side.progress) : null;
  return { label: label.slice(0, MAX_LABEL), detail: nonEmpty(side.detail)?.slice(0, MAX_TITLE) ?? null, progress };
}

function sameSide(a: ActivitySide | null, b: ActivitySide | null): boolean {
  if (a === null || b === null) return a === b;
  return a.label === b.label && a.detail === b.detail && a.progress === b.progress;
}

function sameActivity(a: Activity | null, b: Activity | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.kind === b.kind &&
    a.label === b.label &&
    a.detail === b.detail &&
    a.progress === b.progress &&
    a.elapsedMs === b.elapsedMs &&
    a.durationMs === b.durationMs &&
    sameSide(a.secondary ?? null, b.secondary ?? null)
  );
}

/** What the capsule shows: the activity, else an older Core's notice (indeterminate), else nothing. */
export function shownActivity(state: Pick<OverlayState, "activity" | "notice">): Activity | null {
  if (state.activity) return state.activity;
  if (state.notice === null) return null;
  return { kind: "notice", label: state.notice, detail: null, progress: null, elapsedMs: null, durationMs: null };
}

export function reduce(state: OverlayState, action: Action): OverlayState {
  switch (action.type) {
    case "connection":
      // A dropped feed means nobody is driving the overlay: stop claiming she is talking.
      return action.connected
        ? { ...state, connected: true }
        : { ...state, connected: false, speaking: false, activity: null, gift: null, screens: [] };
    case "speaking":
      return { ...state, speaking: action.state === "started" };
    case "emotion":
      return { ...state, emotion: { name: action.name, intensity: action.intensity } };
    case "status":
      return { ...state, status: action.status };
    case "notice": {
      const notice = action.text === "" ? null : action.text;
      return notice === state.notice ? state : { ...state, notice };
    }
    case "activity":
      return sameActivity(state.activity, action.activity) ? state : { ...state, activity: action.activity };
    case "gift":
      return action.text === state.gift ? state : { ...state, gift: action.text };
    case "screen":
      return reduceScreen(state, action);
    case "screen_done": {
      // Only the card on the screen can be done; a late or repeated ack is nothing.
      const [head, ...rest] = state.screens;
      return head !== undefined && head.id === action.id ? { ...state, screens: rest } : state;
    }
    case "subtitle":
      return reduceSubtitle(state, action);
    case "levels":
    case "touch":
    case "chat":
    case "chat_focus":
    case "danmaku":
    case "danmaku_clear":
    case "game":
      return state;
  }
}

/** Queues the card; over the cap the oldest one that is only waiting goes (never the one on screen). */
function reduceScreen(state: OverlayState, m: Extract<FeedMessage, { type: "screen" }>): OverlayState {
  const id = state.screenSeq + 1;
  const card: ScreenCard = { id, name: m.name, text: m.text };
  const screens = [...state.screens, card];
  if (screens.length > MAX_SCREEN_CARDS) screens.splice(1, 1);
  return { ...state, screens, screenSeq: id };
}

function reduceSubtitle(state: OverlayState, m: Extract<FeedMessage, { type: "subtitle" }>): OverlayState {
  const cur = state.subtitle;
  const same = cur !== null && cur.turn === m.turn;
  // A late partial of a turn that already ended must not reopen it.
  if (same && cur.final && !m.final) return state;
  // Nothing changed (the Stage re-sends the latest subtitle to a new client, and may repeat finals).
  if (same && cur.text === m.text && cur.final === m.final) return state;
  const subtitle: Subtitle | null = m.text.trim() === "" && m.final ? null : { turn: m.turn, text: m.text, final: m.final };
  return { ...state, subtitle, subtitleSeq: state.subtitleSeq + 1 };
}
