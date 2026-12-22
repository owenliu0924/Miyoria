// The chat panel's DOM: one sheet of glass, the newest item at the bottom, older ones pushed up and
// faded out at its top. Items are keyed, so a new one slides in and the rest are not rebuilt.
import { type ChatItem, ChatLog, hueOf, initialOf } from "./chat.js";
import type { FeedMessage } from "./feed.js";
import { present, reflow } from "./motion.js";

function el(tag: string, className: string, parent: Element, text?: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  parent.append(e);
  return e;
}

export class ChatPanel {
  readonly #log = new ChatLog();
  readonly #panel: HTMLElement;
  readonly #list: HTMLElement;
  readonly #rows = new Map<string, HTMLElement>();

  constructor(parent: Element) {
    this.#panel = el("section", "chat is-out", parent);
    this.#panel.hidden = true;
    el("h2", "chat__title", this.#panel, "聊天室");
    this.#list = el("div", "chat__list", el("div", "chat__clip", this.#panel));
  }

  receive(m: FeedMessage): void {
    if (this.#log.receive(m)) this.#render();
  }

  #render(): void {
    const items = this.#log.items;
    const wanted = new Set(items.map((i) => i.key));
    for (const [key, row] of this.#rows) {
      if (wanted.has(key)) continue;
      // Far above the panel's fade by now: nothing to see leave.
      row.remove();
      this.#rows.delete(key);
    }
    const first = this.#rows.size === 0;
    let added = 0;
    for (const item of items) {
      const row = this.#rows.get(item.key);
      if (row) {
        row.classList.toggle("is-answering", item.answering);
        const text = row.querySelector(".chat__gift");
        if (item.kind === "gift" && text) text.textContent = item.text;
        continue;
      }
      const made = rowOf(item);
      this.#rows.set(item.key, made);
      this.#list.append(made);
      added += made.offsetHeight + gapOf(this.#list);
    }
    present(this.#panel, items.length > 0);
    if (added === 0 || first) return;
    // The list starts where it was and moves up by what was added.
    this.#list.classList.add("no-motion");
    this.#list.style.transform = `translateY(${added}px)`;
    reflow(this.#list);
    this.#list.classList.remove("no-motion");
    this.#list.style.transform = "";
  }
}

function gapOf(list: HTMLElement): number {
  return Number.parseFloat(getComputedStyle(list).rowGap) || 0;
}

function rowOf(item: ChatItem): HTMLElement {
  const row = document.createElement("div");
  row.className = `chat__item chat__item--${item.kind}`;
  row.classList.toggle("is-answering", item.answering);
  if (item.kind === "gift") {
    el("span", "chat__gift", row, item.text);
    return row;
  }
  if (item.kind === "paid") {
    const head = el("div", "chat__paid", row);
    el("span", "chat__payer", head, item.name);
    if (item.price !== null) el("span", "chat__price", head, `${item.price} 魚幣`);
    el("div", "chat__text", row, item.text);
    return row;
  }
  const avatar = el("span", "chat__avatar", row, initialOf(item.name));
  avatar.style.setProperty("--hue", String(hueOf(item.name)));
  const body = el("div", "chat__body", row);
  const who = el("div", "chat__who", body);
  el("span", "chat__name", who, item.name);
  if (item.voice) el("span", "chat__via", who, "用說的");
  el("span", "chat__answer", who, "她正在回這句");
  el("div", "chat__text", body, item.text);
  return row;
}

