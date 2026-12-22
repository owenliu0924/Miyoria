import "./style.css";
import type { OverlayReply } from "@miyoria/contracts/overlay";
import { Backdrop } from "./backdrop.js";
import { parseConfig } from "./config.js";
import { connectFeed, type FeedConnection } from "./connection.js";
import { startDemo } from "./demo.js";
import { Overlay } from "./view.js";

const cfg = parseConfig(window.location.search, window.location);
document.documentElement.style.setProperty("--scale", String(cfg.scale));
document.documentElement.dataset.layout = cfg.layout;

const root = document.getElementById("app");
if (!root) throw new Error("#app is missing");

{
  // The page's answers about danmaku lines go back on the feed socket (only while it is open; the
  // node counts what was not answered before a drop as lost). The demo has nobody to answer.
  let feed: FeedConnection | undefined;
  const reply = (r: OverlayReply): void => {
    if (cfg.demo) console.debug("overlay reply", r);
    else feed?.send(r);
  };
  const page =
    cfg.layer === "backdrop" ? new Backdrop(root, cfg, reply) : new Overlay(root, cfg, reply);

  if (page instanceof Backdrop && !page.live) {
    // A still picture: no feed.
  } else if (cfg.demo) {
    page.dispatch({ type: "connection", connected: true });
    startDemo((m) => page.dispatch(m));
  } else {
    // `danmaku_ready` goes out from the view on each (re)connect, when its danmaku layer is on.
    feed = connectFeed({
      url: cfg.ws,
      onMessage: (m) => page.dispatch(m),
      onConnection: (connected) => page.dispatch({ type: "connection", connected }),
    });
  }

  const tick = (now: number): void => {
    page.frame(now);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
