// The chat of the stream as state: what people said to her, paid messages and gifts, newest last.
// Pure (no DOM); chat-view.ts paints it.
import type { FeedMessage } from "./feed.js";

export type ChatItem = {
  /** Tells items apart for the view; a repeated message is still a new item. */
  key: string;
  /** She is answering this one. */
  answering: boolean;
} & (
  | { kind: "line"; id: string; name: string; text: string; voice: boolean }
  | { kind: "paid"; name: string; text: string; price: number | null }
  | { kind: "gift"; text: string }
);

/** Items kept: more than fit the panel, so it is full whatever their height. */
export const MAX_CHAT_ITEMS = 14;

export class ChatLog {
  #items: ChatItem[] = [];
  #seq = 0;
  /** The gift item still being merged into (the Stage updates one line for a few seconds). */
  #gift: string | null = null;

  get items(): readonly ChatItem[] {
    return this.#items;
  }

  /** Takes a feed message; whether anything changed. */
  receive(m: FeedMessage): boolean {
    switch (m.type) {
      case "chat": {
        // A new connection gets the last lines again.
        if (this.#items.some((i) => i.kind === "line" && i.id === m.id)) return false;
        const { id, name, text } = m;
        this.#push({ kind: "line", id, name, text, voice: m.via === "voice" });
        return true;
      }
      case "chat_focus": {
        let changed = false;
        this.#items = this.#items.map((i) => {
          const answering = i.kind === "line" && m.id !== null && i.id === m.id;
          if (answering === i.answering) return i;
          changed = true;
          return { ...i, answering };
        });
        return changed;
      }
      case "screen":
        this.#push({ kind: "paid", name: m.name, text: m.text, price: m.price ?? null });
        return true;
      case "gift": {
        const text = m.text;
        if (text === null) {
          this.#gift = null;
          return false;
        }
        if (this.#items.some((i) => i.key === this.#gift)) {
          this.#items = this.#items.map((i) =>
            i.key === this.#gift && i.kind === "gift" ? { ...i, text } : i,
          );
          return true;
        }
        this.#gift = this.#push({ kind: "gift", text });
        return true;
      }
      default:
        return false;
    }
  }

  #push(item: DistributiveOmit<ChatItem, "key" | "answering">): string {
    this.#seq += 1;
    const key = String(this.#seq);
    this.#items = [...this.#items, { ...item, key, answering: false } as ChatItem].slice(
      -MAX_CHAT_ITEMS,
    );
    return key;
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** The avatar's letter: the first character of the name. */
export function initialOf(name: string): string {
  return ([...name.trim()][0] ?? "?").toUpperCase();
}

/** A colour of the avatars per name, always the same one. */
export function hueOf(name: string): number {
  let h = 0;
  for (const c of name) h = (h * 31 + (c.codePointAt(0) ?? 0)) >>> 0;
  return h % 360;
}
