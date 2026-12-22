// DOM for the overlay. Holds the reducer state plus the time-based bits the reducer must not know about
// (typewriter position, linger timers) and paints them from one animation-frame loop. Everything that
// appears, disappears or changes goes through motion.ts, so nothing pops.
import type { OverlayReply } from "@miyoria/contracts/overlay";
import { ActivityCapsule } from "./activity.js";
import type { OverlayConfig } from "./config.js";
import { DanmakuLayer } from "./danmaku-view.js";
import {
  type Action,
  initialState,
  type OverlayState,
  reduce,
  type ScreenCard,
  shownActivity,
} from "./feed.js";
import { GameStrip } from "./game-view.js";
import { emotionColor } from "./emotion.js";
import { isPresent, present, Swap } from "./motion.js";
import {
  advance,
  cpLength,
  lingerMs,
  reconcile,
  splitAt,
  STALE_PARTIAL_MS,
} from "./typewriter.js";
import { MAX_TOUCHES, type Touch, TouchSet } from "./touch.js";
import { Wave } from "./wave.js";

/** How long one paid message stays up before the next one comes. */
export const SCREEN_SHOW_MS = 12_000;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  parent?: Element,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  parent?.append(e);
  return e;
}

export class Overlay {
  private state: OverlayState = initialState();

  // subtitle timing (ms on the rAF clock)
  private text = "";
  private turn = "";
  private final = false;
  private shown = 0; // code points revealed (fractional while stepping)
  private paintedShown = -1;
  private seenSeq = 0;
  private lastFrame = 0;
  private lastUpdateAt = 0;
  private completeAt: number | null = null;
  private quietSince = 0; // when her voice last stopped (or the subtitle last changed while silent)
  private visible = false;
  private clearTimer: ReturnType<typeof setTimeout> | undefined;

  private readonly subtitle: HTMLElement;
  private readonly shownEl: HTMLElement;
  private readonly restEl: HTMLElement;
  private readonly subtitleClip: HTMLElement;
  /** 直播中, and what the stream is when she does nothing in particular. */
  private readonly live: HTMLElement;
  private readonly idle: HTMLElement;
  private readonly offline: HTMLElement;
  private readonly wave: Wave;
  private readonly activity: ActivityCapsule;
  private readonly gift: HTMLElement;
  private readonly giftText: Swap;
  private readonly screen: HTMLElement;
  private readonly screenBody: Swap;
  private readonly touchLayer: HTMLElement;
  private readonly touches = new TouchSet();
  private readonly touchEls = new Map<number, HTMLElement>();
  /** Paid lines crossing the top of the picture; null when `show=` leaves them out. */
  private readonly danmaku: DanmakuLayer | null;
  /** The numbers of her game; only in its layout. */
  private readonly game: GameStrip | null;
  /** The card whose time is running, and its timer. */
  private screenShown: number | null = null;
  private screenTimer: ReturnType<typeof setTimeout> | undefined;

  /** `reply` takes the page's answers about danmaku lines (to the socket, or nowhere in the demo). */
  constructor(
    root: HTMLElement,
    private readonly cfg: OverlayConfig,
    reply: (r: OverlayReply) => void = () => {},
  ) {
    root.replaceChildren();
    const main = el("main", "overlay", root);

    this.wave = new Wave(main);
    // The chat layout has the chat along the left edge, where the bars would stand.
    const singing = cfg.layout === "sing";
    this.wave.hidden = !singing || !cfg.show.has("wave");

    // Paid lines crossing the top of the picture. Under every plate (the panel, the gift line, the
    // paid message), so those stay readable; a line passes behind them and comes out again. In the
    // chat layout they pass behind her instead, on the backdrop (backdrop.ts).
    this.danmaku = cfg.layout !== "default" && cfg.show.has("danmaku") ? new DanmakuLayer(main, cfg.danmakuBand, reply) : null;

    this.game = cfg.layout === "game" && cfg.show.has("game") ? new GameStrip(main) : null;

    this.subtitle = el("section", "subtitle is-hidden", main);
    this.subtitleClip = el("div", "subtitle__clip", this.subtitle);
    const p = el("p", "subtitle__text", this.subtitleClip);
    this.shownEl = el("span", "subtitle__shown", p);
    this.restEl = el("span", "subtitle__rest", p);
    this.subtitle.hidden = !cfg.show.has("subtitles");

    // Top left: 直播中 and, beside it, what she is doing.
    this.live = el("div", "live is-out", main, "直播中");
    this.live.hidden = true;
    this.idle = el("div", "idle is-out", main, "和大家聊天");
    this.idle.hidden = true;

    // What she is doing. Also shows an older Core's notice
    // (「準備歌曲中…」).
    this.activity = new ActivityCapsule(main);

    // The line for what people fed her (top centre; the chat layout has it in the chat).
    this.gift = el("div", "gift is-out", main);
    this.gift.hidden = true;
    this.gift.setAttribute("role", "status");
    this.giftText = new Swap(el("span", "gift__text", this.gift));

    // Paid messages, one at a time (under the gift line; the chat layout has them in the chat).
    this.screen = el("div", "shout is-out", main);
    this.screen.hidden = true;
    this.screen.setAttribute("role", "status");
    this.screenBody = new Swap(el("div", "shout__body", this.screen));

    // Where viewers touched the stream on the website: a ripple and a small heart, at the same
    // place of this 1920x1080 canvas as on their picture.
    this.touchLayer = el("div", "touches", main);
    this.touchLayer.hidden = !cfg.show.has("touches");
    this.touchLayer.setAttribute("aria-hidden", "true");

    this.offline = el("div", "offline is-out", main, "feed offline");
    this.offline.hidden = true;

    this.render();
  }

  dispatch(action: Action): void {
    if (action.type === "levels") {
      // Same clock as the rAF timestamps, but not tied to a frame having run.
      this.wave.level(action.rms, action.bands, performance.now());
      return;
    }
    if (action.type === "touch") {
      this.showTouch(action);
      return;
    }
    // With the layer hidden, lines are not answered at all (the node does not wait for this page).
    if (action.type === "danmaku") {
      this.danmaku?.receive(action, performance.now());
      return;
    }
    if (action.type === "danmaku_clear") {
      this.danmaku?.clear();
      return;
    }
    if (action.type === "game") {
      this.game?.show(action.play);
      return;
    }
    if (action.type === "connection") {
      if (action.connected) this.danmaku?.ready();
      else {
        this.danmaku?.disconnect();
        this.game?.show(null);
      }
    }
    const prev = this.state;
    this.state = reduce(prev, action);
    if (this.state === prev) return;
    if (action.type === "speaking" && !this.state.speaking) this.quietSince = this.lastFrame;
    if (this.state.subtitleSeq !== this.seenSeq) this.onSubtitle();
    this.render();
  }

  /** Call once per animation frame with the rAF timestamp. */
  frame(now: number): void {
    const dt = this.lastFrame === 0 ? 0 : Math.min(100, now - this.lastFrame);
    this.lastFrame = now;

    if (this.visible) {
      const total = cpLength(this.text);
      if (this.shown < total) {
        this.shown = advance({ shown: this.shown, total, dtMs: dt, final: this.final, cps: this.cfg.cps });
      }
      this.paintText();
      if (this.shown >= total) this.completeAt ??= now;
      this.maybeHide(now, total);
    }
    this.wave.frame(dt, now);
    this.danmaku?.frame(now);
    for (const id of this.touches.expire(performance.now())) this.dropTouch(id);
    present(this.offline, this.cfg.debug && !this.state.connected);
  }

  // ── touches ──────────────────────────────────────────────────────────────

  private showTouch({ x, y, part }: Touch): void {
    if (!this.cfg.show.has("touches")) return;
    const { touch, dropped } = this.touches.add({ x, y, part }, performance.now());
    for (const id of dropped) this.dropTouch(id);
    const e = el("div", `touch touch--${part}`, this.touchLayer);
    e.style.left = `${(x * 100).toFixed(2)}%`;
    e.style.top = `${(y * 100).toFixed(2)}%`;
    el("i", "touch__ripple", e);
    e.insertAdjacentHTML(
      "beforeend",
      '<svg class="touch__heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 2.6 4.5 6.3 4.5c2.1 0 3.9 1.2 5.7 3.2 1.8-2 3.6-3.2 5.7-3.2 3.7 0 5.4 3.9 3.9 7.3C19.5 16.4 12 21 12 21z"/></svg>',
    );
    this.touchEls.set(touch.id, e);
    // The set holds the cap; this only guards the DOM against a bug in it.
    while (this.touchEls.size > MAX_TOUCHES) this.dropTouch(this.touchEls.keys().next().value as number);
  }

  private dropTouch(id: number): void {
    this.touchEls.get(id)?.remove();
    this.touchEls.delete(id);
  }

  // ── subtitle ─────────────────────────────────────────────────────────────

  private onSubtitle(): void {
    const sub = this.state.subtitle;
    this.seenSeq = this.state.subtitleSeq;
    const now = this.lastFrame;
    if (!sub) {
      this.hide();
      return;
    }
    if (this.clearTimer) clearTimeout(this.clearTimer);
    this.clearTimer = undefined;

    const sameTurn = this.visible && sub.turn === this.turn;
    this.shown = sameTurn ? reconcile(this.shown, this.text, sub.text) : 0;
    this.text = sub.text;
    this.turn = sub.turn;
    this.final = sub.final;
    this.lastUpdateAt = now;
    this.completeAt = null;
    if (!this.state.speaking) this.quietSince = now;
    this.paintedShown = -1;
    if (!this.visible) {
      this.visible = true;
      this.subtitle.classList.remove("is-hidden");
    }
    this.subtitle.classList.toggle("is-final", sub.final);
    if (this.cfg.cps >= 200) this.shown = cpLength(sub.text); // effectively "no typewriter"
  }

  private maybeHide(now: number, total: number): void {
    if (this.state.speaking) return; // never take the words away while she is still saying them
    const quiet = Math.max(this.quietSince, this.lastUpdateAt);
    if (this.final) {
      if (this.completeAt !== null && this.shown >= total && now - Math.max(this.completeAt, quiet) > lingerMs(this.text)) {
        this.hide();
      }
    } else if (now - quiet > STALE_PARTIAL_MS) {
      this.hide();
    }
  }

  private hide(): void {
    if (!this.visible) return;
    this.visible = false;
    this.subtitle.classList.add("is-hidden");
    // Keep the words while the plate fades out, then drop them so the next line starts from a clean plate.
    this.clearTimer = setTimeout(() => {
      this.shownEl.textContent = "";
      this.restEl.textContent = "";
      this.paintedShown = -1;
    }, 600);
  }

  private paintText(): void {
    const n = Math.floor(this.shown);
    if (n === this.paintedShown) return;
    this.paintedShown = n;
    // The whole line is laid out from the first frame (the unrevealed part is transparent), so
    // words never jump to the next line while they are being typed.
    const [a, b] = splitAt(this.text, n);
    this.shownEl.textContent = a;
    this.restEl.textContent = b;
    // A long turn is taller than its place: the words being said stay in view.
    const clip = this.subtitleClip;
    if (clip.scrollHeight > clip.clientHeight + 1) {
      const end = this.shownEl.getBoundingClientRect().bottom - clip.getBoundingClientRect().top;
      clip.scrollTop += end - clip.clientHeight;
    } else clip.scrollTop = 0;
  }

  // ── paid screen messages ─────────────────────────────────────────────────

  /** Shows the first card of the queue for `SCREEN_SHOW_MS`, then tells the reducer it is done. */
  private renderScreen(): void {
    const card = this.cfg.layout === "sing" && this.cfg.show.has("screen") ? (this.state.screens[0] ?? null) : null;
    if (card === null) {
      clearTimeout(this.screenTimer);
      this.screenTimer = undefined;
      this.screenShown = null;
      present(this.screen, false);
      return;
    }
    if (card.id === this.screenShown) return;
    this.screenShown = card.id;
    this.screenBody.set(String(card.id), (item) => screenCard(item, card), !isPresent(this.screen));
    present(this.screen, true);
    clearTimeout(this.screenTimer);
    this.screenTimer = setTimeout(() => this.dispatch({ type: "screen_done", id: card.id }), SCREEN_SHOW_MS);
  }

  // ── everything else ──────────────────────────────────────────────────────

  private render(): void {
    const { emotion, status } = this.state;
    const show = this.cfg.show;
    const singing = this.cfg.layout === "sing";

    if (emotion) {
      const c = emotionColor(emotion.name);
      this.wave.accent(c);
      this.activity.accent(c);
    }
    const doing = show.has("activity") ? shownActivity(this.state) : null;
    this.activity.show(doing);
    const live = show.has("live") && status?.streaming === true;
    present(this.live, live);
    present(this.idle, live && this.cfg.layout === "default" && doing === null);

    const gift = singing && show.has("gifts") ? this.state.gift : null;
    if (gift !== null) this.giftText.text(gift, !isPresent(this.gift));
    present(this.gift, gift !== null);

    this.renderScreen();
  }
}

/** The card on the screen for a paid message. */
function screenCard(item: HTMLElement, card: ScreenCard): void {
  item.classList.add("shout__card");
  const head = el("div", "shout__head", item);
  el("span", "shout__tag", head, "留言");
  el("span", "shout__name", head, card.name);
  el("div", "shout__text", item, card.text);
}
