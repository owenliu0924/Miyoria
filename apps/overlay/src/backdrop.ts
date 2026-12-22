// The backdrop layer (`?layer=backdrop`): everything behind her. A still picture
// (`/overlay/backdrop`, the Stage's `overlay_backdrop`), or near-black without one.
//
// In the chat layout it also holds the chat and the danmaku: her model is a source between this
// page and the overlay, so the lines pass behind her, and the chat's glass really blurs the
// picture under it (a page can only blur what it draws itself).
//
// The `sing` layout adds the song video's screen: grey-black glass between songs, and a 1px edge and
// soft shadow around the video. Its place is `--video-*` in style.css; OBS puts the video there. Its
// danmaku cross the video, on the overlay.
import type { OverlayReply } from "@miyoria/contracts/overlay";
import { ChatPanel } from "./chat-view.js";
import type { OverlayConfig } from "./config.js";
import { DanmakuLayer } from "./danmaku-view.js";
import type { Action } from "./feed.js";

/** Served by the Stage next to the overlay's files. */
export const BACKDROP_URL = "backdrop";

function div(className: string, parent: Element): HTMLElement {
  const e = document.createElement("div");
  e.className = className;
  parent.append(e);
  return e;
}

export class Backdrop {
  readonly #danmaku: DanmakuLayer | null = null;
  readonly #chat: ChatPanel | null = null;

  constructor(root: HTMLElement, cfg: OverlayConfig, reply: (r: OverlayReply) => void) {
    root.replaceChildren();
    const stage = div("backdrop", root);
    const art = document.createElement("img");
    art.className = "backdrop__art";
    art.alt = "";
    art.decoding = "async";
    // No picture configured (404) or a broken file: the plain colour alone.
    art.addEventListener("error", () => art.remove(), { once: true });
    art.src = BACKDROP_URL;
    stage.append(art);
    div("backdrop__shade", stage);
    if (cfg.layout === "sing") {
      div("screen", stage);
      return;
    }
    if (cfg.show.has("danmaku")) this.#danmaku = new DanmakuLayer(stage, cfg.danmakuBand, reply);
    if (cfg.show.has("chat")) this.#chat = new ChatPanel(stage);
  }

  /** Whether this page needs the feed (the sing layout's is a still picture). */
  get live(): boolean {
    return this.#danmaku !== null || this.#chat !== null;
  }

  dispatch(action: Action): void {
    switch (action.type) {
      case "connection":
        if (action.connected) this.#danmaku?.ready();
        else this.#danmaku?.disconnect();
        return;
      case "danmaku":
        this.#danmaku?.receive(action, performance.now());
        return;
      case "danmaku_clear":
        this.#danmaku?.clear();
        return;
      case "screen_done":
        return;
      default:
        this.#chat?.receive(action);
    }
  }

  /** Call once per animation frame with the rAF timestamp. */
  frame(now: number): void {
    this.#danmaku?.frame(now);
  }
}
