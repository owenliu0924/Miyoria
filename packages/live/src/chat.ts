// The stream's chat: what people say to her in the listed channels, as lines for the overlay.
//
// The picture can be watched by anyone, so the place rule is the live page's (privacy.ts, rule 1): a
// listed channel of a server, never a DM. Here a line does carry its sender's display name, because
// a chat without names is no chat; the owner turns the whole thing on by listing the channel. The
// words pass moderation, and mentions, links and Discord's long ids are taken out first. Nothing
// is shown when moderation cannot be asked.

import {
  type BusEvent,
  type ContextKey,
  Events,
  is,
  LIVE_CHAT_ID_MAX,
  LIVE_CHAT_NAME_MAX,
  LIVE_CHAT_TEXT_MAX,
  type LiveChatData,
  type LiveChatFocusData,
} from "@miyoria/types";
import { isPublicPlace } from "./privacy.js";

/** Topics the chat follows. */
export const CHAT_TOPICS: readonly string[] = [
  Events.PlatformMessageCreated.type,
  Events.VoiceUtteranceEvent.type,
  Events.AgentTurnFocus.type,
];

/** Lines remembered, to tell which of them she is answering. */
const MAX_SHOWN = 50;

export interface ChatOptions {
  channels: readonly string[];
  /** Whether what people say in a voice channel is shown too. */
  voice: boolean;
  /** Moderation's verdict on a line; `null` when there is no moderation. */
  moderate: (text: string) => boolean | null;
}

export type ChatNews =
  | { kind: "line"; line: LiveChatData }
  | { kind: "focus"; focus: LiveChatFocusData };

const cut = (text: string, max: number): string => {
  const chars = [...text];
  // The limits are counted in UTF-16 units: an emoji may take two.
  let out = chars.slice(0, max).join("");
  if (out.length <= max && chars.length <= max) return out;
  while (out.length > max - 1) out = [...out].slice(0, -1).join("");
  return `${out}…`;
};

/** One line without what must not be read off the picture: spoilers, links, raw mentions, long ids. */
export function chatText(raw: string): string {
  return raw
    .replace(/\|\|[\s\S]*?\|\|/g, " … ")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/<(?:@[!&]?|#|a?:\w+:)\d+>/g, " ")
    .replace(/\d{15,}/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Bus events in, chat lines and the one she is answering out. */
export class LiveChatLines {
  readonly #channels: ReadonlySet<string>;
  readonly #voice: boolean;
  readonly #moderate: ChatOptions["moderate"];
  readonly #shown: string[] = [];
  /** The turn whose line is marked, and the line. */
  #focus: { turn: string; id: string } | null = null;

  constructor(options: ChatOptions) {
    this.#channels = new Set(options.channels);
    this.#voice = options.voice;
    this.#moderate = options.moderate;
  }

  onEvent(event: BusEvent): ChatNews | null {
    if (is(Events.PlatformMessageCreated, event)) {
      const m = event.data;
      if (m.author.is_bot || m.self === true || m.card === true) return null;
      return this.#line(m.id.context, m.id.id, m.author.display_name, m.text, "text");
    }
    if (is(Events.VoiceUtteranceEvent, event)) {
      const u = event.data;
      if (!this.#voice || u.speaker.is_bot) return null;
      return this.#line(u.context, u.id, u.speaker.display_name, u.text, "voice");
    }
    if (is(Events.AgentTurnFocus, event)) {
      const { turn, phase, focus } = event.data;
      if (phase === "done") {
        if (this.#focus?.turn !== turn) return null;
        this.#focus = null;
        return { kind: "focus", focus: { id: null } };
      }
      if (phase === "debounce") return null;
      const id = focus
        .filter((ref) => isPublicPlace(ref.context, this.#channels))
        .map((ref) => ref.id)
        .findLast((ref) => this.#shown.includes(ref));
      if (id === undefined || (this.#focus?.turn === turn && this.#focus.id === id)) return null;
      this.#focus = { turn, id };
      return { kind: "focus", focus: { id } };
    }
    return null;
  }

  #line(
    context: ContextKey,
    id: string,
    rawName: string,
    raw: string,
    via: LiveChatData["via"],
  ): ChatNews | null {
    if (!isPublicPlace(context, this.#channels) || id === "" || id.length > LIVE_CHAT_ID_MAX) {
      return null;
    }
    const text = cut(chatText(raw), LIVE_CHAT_TEXT_MAX);
    const name = cut(chatText(rawName), LIVE_CHAT_NAME_MAX);
    if (text === "" || name === "") return null;
    if (this.#moderate(text) !== true || this.#moderate(name) !== true) return null;
    this.#shown.push(id);
    if (this.#shown.length > MAX_SHOWN) this.#shown.shift();
    return { kind: "line", line: { id, name, text, via } };
  }
}
