// How the game she plays goes, under its picture (`layout=game`): the map, her accuracy, combo and
// misses, and how far it is. The game itself shows none of it (its HUD is off for the player).
import type { FeedMessage } from "./feed.js";
import { present } from "./motion.js";

export type GamePlay = NonNullable<Extract<FeedMessage, { type: "game" }>["play"]>;

export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** 0..1 of the map; 0 while its length is not known. */
export function progressOf(play: Pick<GamePlay, "elapsed_ms" | "duration_ms">): number {
  return play.duration_ms === null ? 0 : Math.min(play.elapsed_ms / play.duration_ms, 1);
}

function el(tag: string, className: string, parent: Element, text = ""): HTMLElement {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  parent.append(e);
  return e;
}

export class GameStrip {
  readonly #root: HTMLElement;
  readonly #fill: HTMLElement;
  readonly #title: HTMLElement;
  readonly #about: HTMLElement;
  readonly #accuracy: HTMLElement;
  readonly #combo: HTMLElement;
  readonly #miss: HTMLElement;

  constructor(parent: Element) {
    this.#root = el("section", "game is-out", parent);
    this.#root.hidden = true;
    this.#fill = el("div", "game__fill", el("div", "game__track", this.#root));
    const what = el("div", "game__what", this.#root);
    this.#title = el("div", "game__title", what);
    this.#about = el("div", "game__about", what);
    const figure = (label: string): HTMLElement => {
      const f = el("div", "game__figure", this.#root);
      const value = el("span", "game__value", f);
      el("span", "game__label", f, label);
      return value;
    };
    this.#accuracy = figure("準度");
    this.#combo = figure("連擊");
    this.#miss = figure("miss");
  }

  show(play: GamePlay | null): void {
    present(this.#root, play !== null);
    if (play === null) return;
    const loading = play.phase === "loading";
    this.#title.textContent = play.title;
    this.#about.textContent = [
      ...(play.stars === null ? [] : [`★ ${play.stars.toFixed(2)}`]),
      loading
        ? "準備中"
        : play.duration_ms === null
          ? clock(play.elapsed_ms)
          : `${clock(play.elapsed_ms)} / ${clock(play.duration_ms)}`,
    ].join("　");
    this.#accuracy.textContent = play.accuracy === null ? "–" : `${(play.accuracy * 100).toFixed(2)}%`;
    this.#combo.textContent = `${play.combo}x`;
    this.#miss.textContent = String(play.miss);
    this.#fill.style.transform = `scaleX(${loading ? 0 : progressOf(play)})`;
  }
}
