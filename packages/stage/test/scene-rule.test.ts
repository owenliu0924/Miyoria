// The scene as a pure function of her situation, and the director reading it from the
// ActivityManager's snapshots (her override, one mutex for every switch).

import type { ActivitySnapshot } from "@miyoria/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CURTAIN_GRACE_MS,
  factsOf,
  NO_FACTS,
  pickScene,
  SceneDirector,
  type SceneMemory,
  SceneRoles,
  type ScenesConfig,
  ScenesConfigSchema,
  sceneWants,
} from "../src/index.js";

// "Web" fits no role by its name: the tests that browse give it the `browse` role.
const SCENES = ["Just Chatting", "Web", "BRB", "Starting Soon", "Ending", "Camera", "Karaoke"];
const BROWSE_ROLE = { browse: "Web" };
const T0 = Date.UTC(2026, 10, 3, 20, 0, 0);
const at = (ms: number) => new Date(T0 + ms).toISOString();

function config(overrides: Partial<ScenesConfig> = {}): ScenesConfig {
  return { ...ScenesConfigSchema.parse({ classify: false }), ...overrides };
}

async function roles(cfg: ScenesConfig): Promise<SceneRoles> {
  const r = new SceneRoles(cfg, {
    settings: () => undefined,
    router: () => undefined,
    signal: new AbortController().signal,
  });
  r.observe(SCENES);
  await r.idle();
  return r;
}

const MEMORY: SceneMemory = {
  ended: false,
  endingUntil: 0,
  returnTo: null,
  lastActivity: T0,
  voiceThisLive: false,
};

function snap(over: Partial<ActivitySnapshot> = {}): ActivitySnapshot {
  return {
    version: 1,
    at: at(0),
    presence: { type: "none" },
    broadcast: { type: "off" },
    activity: { type: "idle", since: at(0) },
    override: null,
    scene: null,
    ...over,
  };
}

const LIVE = {
  type: "live" as const,
  guild: "g1",
  golive: true,
  obs: true,
  task: null,
  since: at(0),
};
const BROWSE = {
  type: "browse" as const,
  target: "鯨魚的資料",
  phase: "running" as const,
  task: null,
  failure: null,
  since: at(0),
};

describe("scene rule", () => {
  it("is a function of presence, broadcast, activity and the override", async () => {
    const cfg = config({ starting_ms: 30_000, roles: BROWSE_ROLE });
    const r = await roles(cfg);
    const scene = (s: ActivitySnapshot, now: number) =>
      pickScene(
        sceneWants(factsOf(s, now), MEMORY, cfg, (x) => r.roleOf(x), now),
        (role) => r.resolve(role),
      )?.scene ?? null;
    expect(scene(snap(), T0)).toBe("Just Chatting");
    expect(scene(snap({ activity: BROWSE }), T0)).toBe("Web");
    // Starting to browse is not browsing yet; a failed browse is not either.
    expect(scene(snap({ activity: { ...BROWSE, phase: "starting" } }), T0)).toBe("Just Chatting");
    expect(
      scene(
        snap({
          activity: {
            ...BROWSE,
            phase: "failed",
            failure: { code: "disconnected", detail: "x", at: at(0) },
          },
        }),
        T0,
      ),
    ).toBe("Just Chatting");
    expect(scene(snap({ broadcast: LIVE }), T0 + 1_000)).toBe("Starting Soon");
    expect(scene(snap({ broadcast: LIVE }), T0 + 31_000)).toBe("Just Chatting");
    // Her override wins while it lasts.
    const override = { scene: "Camera", until: at(60_000), by: "self" };
    expect(scene(snap({ activity: BROWSE, override }), T0 + 10_000)).toBe("Camera");
    expect(scene(snap({ activity: BROWSE, override }), T0 + 61_000)).toBe("Web");
  });

  it("a game takes its scene, or chat without one, and is never away", async () => {
    const game = { ...BROWSE, type: "game" as const, target: "A - B" };
    const sceneFor = async (over: Record<string, string>) => {
      const cfg = config({ roles: over });
      const r = await roles(cfg);
      const facts = factsOf(snap({ activity: game, broadcast: LIVE }), T0 + 31_000);
      return pickScene(
        sceneWants(facts, MEMORY, cfg, (x) => r.roleOf(x), T0 + 31_000),
        (role) => r.resolve(role),
      )?.scene;
    };
    expect(await sceneFor({ game: "Camera" })).toBe("Camera");
    expect(await sceneFor({})).toBe("Just Chatting");
  });

  it("web browsing takes the browse scene, the old threads scene, or chat, in that order", async () => {
    const sceneFor = async (
      activity: ActivitySnapshot["activity"],
      over: Record<string, string>,
    ) => {
      const cfg = config({ roles: over });
      const r = await roles(cfg);
      const facts = factsOf(snap({ activity }), T0);
      return pickScene(
        sceneWants(facts, MEMORY, cfg, (x) => r.roleOf(x), T0),
        (role) => r.resolve(role),
      )?.scene;
    };
    // The target is a search: it names no role.
    expect(factsOf(snap({ activity: BROWSE }), T0)).toMatchObject({ browsing: true });
    expect(await sceneFor(BROWSE, { browse: "Camera", threads: "Karaoke" })).toBe("Camera");
    expect(await sceneFor(BROWSE, { threads: "Karaoke" })).toBe("Karaoke");
    expect(await sceneFor(BROWSE, {})).toBe("Just Chatting");
    // A browse target that happens to look like a role name does not pick that role.
    expect(await sceneFor({ ...BROWSE, target: "karaoke" }, { karaoke: "Karaoke" })).toBe(
      "Just Chatting",
    );
  });

  it("a broadcast that is only being started is not live yet (no starting/ending flap)", () => {
    const starting = snap({
      broadcast: {
        type: "starting",
        guild: "g1",
        golive: false,
        obs: false,
        task: "t",
        since: at(0),
      },
    });
    expect(factsOf(starting, T0).live).toBe(false);
    expect(factsOf(snap({ broadcast: { ...LIVE, obs: false } }), T0).live).toBe(true);
    expect(
      factsOf(
        snap({
          presence: {
            type: "in",
            channel: { platform: "discord", scope: "g1", channel: "v", kind: "voice" },
            since: at(0),
          },
        }),
        T0,
      ),
    ).toEqual({
      ...NO_FACTS,
      inVoice: true,
    });
  });
});

describe("director on snapshots", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function rig(cfg: ScenesConfig, delayMs = 0) {
    const r = await roles(cfg);
    const switches: string[] = [];
    let current = "Just Chatting";
    let director: SceneDirector;
    const show = (scene: string) => {
      current = scene;
      director.onStatus({ obs: true, streaming: true, scene });
    };
    const apply = async (scene: string, label: string) => {
      // The node reports the new scene before the request is answered.
      show(scene);
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
      switches.push(label);
      return true;
    };
    director = new SceneDirector({
      config: cfg,
      roles: r,
      switchRole: async (role) => {
        const scene = r.resolve(role);
        return scene === null ? false : apply(scene, role);
      },
      switchScene: async (name) => apply(name, `scene:${name}`),
    });
    show(current);
    return { director, switches, current: () => current, show };
  }

  it("follows the snapshot and honours her timed override without a manual hold", async () => {
    const t = await rig(config({ manual_hold_ms: 600_000, roles: BROWSE_ROLE }));
    t.director.onSnapshot(snap({ activity: BROWSE }));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(t.switches).toEqual(["browse"]);
    // Her `stage_scene`: the capability switched already, the snapshot carries the override.
    t.show("Camera");
    t.director.onSnapshot(
      snap({ activity: BROWSE, override: { scene: "Camera", until: at(60_000), by: "self" } }),
    );
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.current()).toBe("Camera");
    expect(t.switches).toEqual(["browse"]);
    // It ends: back to what fits, without the 10-minute manual hold.
    t.director.onSnapshot(snap({ activity: BROWSE }));
    await vi.advanceTimersByTimeAsync(40_000);
    expect(t.switches).toEqual(["browse", "browse"]);
    expect(t.current()).toBe("Web");
    // The raw bus inputs are ignored once snapshots arrive.
    t.director.onSong(true);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(t.current()).toBe("Web");
    t.director.stop();
  });

  it("goes to the game when a map starts, also just after a manual switch, and back after it", async () => {
    const game = { ...BROWSE, type: "game" as const, target: "A - B" };
    const t = await rig(config({ starting_ms: 0, roles: { game: "Web" } }));
    t.director.onSnapshot(snap({ broadcast: LIVE }));
    await vi.advanceTimersByTimeAsync(20_000);
    t.show("Camera");
    t.director.onSnapshot(snap({ broadcast: LIVE, activity: game }));
    await vi.advanceTimersByTimeAsync(10);
    expect(t.current()).toBe("Web");
    // The next map of a queue: nothing to switch.
    t.director.onSnapshot(snap({ broadcast: LIVE, activity: { ...game, target: "C - D" } }));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.current()).toBe("Web");
    t.director.onSnapshot(snap({ broadcast: LIVE }));
    await vi.advanceTimersByTimeAsync(130_000);
    expect(t.current()).toBe("Just Chatting");
    t.director.stop();
  });

  it("the curtain waits for a switch in flight, so its own switch is never taken as manual", async () => {
    const t = await rig(config({ ending_ms: 5_000, starting_ms: 0, roles: BROWSE_ROLE }), 100);
    t.director.onSnapshot(snap({ broadcast: LIVE }));
    await vi.advanceTimersByTimeAsync(10);
    t.director.onSnapshot(snap({ broadcast: LIVE, activity: BROWSE }));
    await vi.advanceTimersByTimeAsync(1_550); // the browse switch is in flight now
    let closed = false;
    void t.director.close().then(() => {
      closed = true;
    });
    await vi.advanceTimersByTimeAsync(200);
    expect(t.switches).toEqual(["browse", "ending"]);
    expect(t.current()).toBe("Ending");
    expect(closed).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(closed).toBe(true);
    t.director.stop();
  });

  it("after the curtain's hold the ending scene stays until the stream stops", async () => {
    // CI 2026-11-10: a switch back to chat went out between the hold and the stop.
    const t = await rig(config({ ending_ms: 50, starting_ms: 0 }));
    t.director.onSnapshot(snap({ broadcast: LIVE }));
    await vi.advanceTimersByTimeAsync(10);
    let closed = false;
    void t.director.close().then(() => {
      closed = true;
    });
    await vi.advanceTimersByTimeAsync(60);
    expect(closed).toBe(true);
    expect(t.current()).toBe("Ending");
    // The stop is late; someone talks meanwhile.
    t.director.onActivity();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.current()).toBe("Ending");
    // It never came: after the grace the director lets go.
    await vi.advanceTimersByTimeAsync(CURTAIN_GRACE_MS);
    expect(t.current()).not.toBe("Ending");
    t.director.stop();
  });

  it("is the SceneRule: the snapshot's scene", async () => {
    const t = await rig(config({ roles: BROWSE_ROLE }));
    const input = snap({ activity: BROWSE });
    expect(t.director.scene(input, T0)).toBe("Web");
    expect(t.director.scene(snap(), T0)).toBe("Just Chatting");
    t.director.stop();
  });
});
