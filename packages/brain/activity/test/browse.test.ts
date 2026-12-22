// Browsing (docs/archive/design/v4-plan.md §8.1 逛網路): no longer the closed Threads extension, but her own
// web reading. It shows while she searches or reads on her own and ends a while after her last
// page, so the public page and the stage can tell what she is doing.

import { Events, type Principal, Principals, toTimestamp } from "@miyoria/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CHAT, FakeWorld, OWEN, until } from "./fake.js";

const IDLE_MS = 60;

function world(): FakeWorld {
  return new FakeWorld({ config: { browse_idle_ms: IDLE_MS } });
}

function decided(
  w: FakeWorld,
  capability: string,
  args: Record<string, string>,
  principal: Principal = Principals.self(CHAT),
  allowed = true,
): void {
  w.emit(Events.GateDecision, {
    id: "d1",
    at: toTimestamp(Date.now()),
    capability,
    risk: "low",
    principal: JSON.parse(JSON.stringify(principal)),
    args,
    why: null,
    turn: null,
    allowed,
    stage: allowed ? "review" : "rate",
    reason: "",
    reviewer: null,
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("browsing", () => {
  it("her own search shows as browsing, and ends a while after her last page", async () => {
    // A fake clock: with real timers a slow machine let the idle time pass between two steps.
    vi.useFakeTimers();
    const w = world();
    decided(w, "web.search", { query: "Minecraft 1.22 新生物" });
    expect(w.service.snapshot().activity).toMatchObject({
      type: "browse",
      target: "Minecraft 1.22 新生物",
      phase: "running",
    });
    await vi.advanceTimersByTimeAsync(IDLE_MS / 2);
    // Reading a page keeps it going (and keeps what she was looking for).
    decided(w, "web.read", { url: "https://minecraft.wiki/w/Mob" });
    await vi.advanceTimersByTimeAsync(IDLE_MS / 2 + 10);
    expect(w.service.snapshot().activity).toMatchObject({ type: "browse" });
    for (let waited = 0; waited < 10 * IDLE_MS; waited += 5) {
      if (w.service.snapshot().activity.type === "idle") break;
      await vi.advanceTimersByTimeAsync(5);
    }
    expect(w.service.snapshot().activity.type).toBe("idle");
  });

  it("a search for someone else, a refused one, or one during a song is not her browsing", () => {
    const w = world();
    decided(w, "web.search", { query: "天氣" }, Principals.user(OWEN, CHAT));
    decided(w, "web.search", { query: "天氣" }, Principals.self(CHAT), false);
    decided(w, "economy.look", { query: "x" });
    expect(w.service.snapshot().activity.type).toBe("idle");
    w.emit(Events.SingCue, { state: "started", song: "s1", title: "夜に駆ける" });
    decided(w, "web.search", { query: "這首歌的歌詞" });
    expect(w.service.snapshot().activity).toMatchObject({ type: "singing", target: "夜に駆ける" });
    w.emit(Events.SingCue, { state: "ended", song: "s1" });
    expect(w.service.snapshot().activity.type).toBe("idle");
  });

  it("can be started and stopped on purpose; chatting takes over", async () => {
    const w = world();
    const start = await w.service.request(
      w.transition({ type: "start", activity: "browse", target: "動畫新番", goal: null }),
    );
    expect(start.status).toBe("started");
    await until(() => w.service.snapshot().activity.type === "browse");
    expect(w.service.snapshot().activity).toMatchObject({ target: "動畫新番" });
    const again = await w.service.request(
      w.transition({ type: "start", activity: "browse", target: "動畫新番", goal: null }),
    );
    expect(again.status).toBe("already");
    const stop = await w.service.request(w.transition({ type: "stop", activity: "browse" }));
    expect(stop.status).toBe("started");
    await until(() => w.service.snapshot().activity.type === "idle");

    decided(w, "web.search", { query: "動畫新番" });
    expect(w.service.snapshot().activity.type).toBe("browse");
    await w.service.request(
      w.transition({ type: "start", activity: "chatting", target: null, goal: null }),
    );
    await until(() => w.service.snapshot().activity.type === "chatting");
    await w.service.request(w.transition({ type: "stop", activity: null }));
    // Chatting ended browsing: when it stops she is idle, not back on the web.
    await until(() => w.service.snapshot().activity.type === "idle");
  });

  it("publishes the change so the stage and the public page see it", () => {
    const w = world();
    decided(w, "web.search", { query: "新聞" });
    const changes = w.published(Events.ActivityChanged);
    expect(changes.at(-1)?.activity).toMatchObject({ type: "browse", target: "新聞" });
  });
});
