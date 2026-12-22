// What the manager sees of the outside world, from the bus: where her voice account is, the Go
// Live and OBS state and the song. Only the manager's state machines read
// these; everyone else reads the `ActivitySnapshot` built from them.

import {
  type ContextKey,
  type Envelope,
  Events,
  is,
  isJsonObject,
  type JsonObject,
  parseSongCue,
  type TurnId,
} from "@miyoria/types";

/** `voice.golive` (published by `@miyoria/voice/voice`). */
export const GOLIVE_TOPIC = Events.VoiceGoLive.type;
/** `stage.status` (published by `stage.link`). */
export const STAGE_STATUS_TOPIC = Events.StageStatus.type;

/** `gate.decision` (published by the actuator registry): her own web calls mean she is browsing. */
export const GATE_DECISION_TOPIC = Events.GateDecision.type;

/** Capabilities that, called by her on her own, are browsing (v4 §8.1 逛網路). */
export const BROWSE_CAPABILITIES: readonly string[] = ["web.search", "web.read"];

/** Every topic the manager follows. */
export const FACT_TOPICS = [
  GATE_DECISION_TOPIC,
  Events.VoiceJoined.type,
  Events.VoiceLeft.type,
  Events.VoiceParticipants.type,
  GOLIVE_TOPIC,
  STAGE_STATUS_TOPIC,
  Events.SingCue.type,
  Events.GameStatus.type,
  Events.AgentTurnStarted.type,
  Events.AgentTurnCompleted.type,
] as const;

/**
 * Where executors publish their task events (`ext.<id>.task.*`): the manager follows them to know
 * which tasks are live and how a steer went.
 */
export const TASK_EVENT_TOPICS = ["ext.*"] as const;

export type GoLiveFact = "starting" | "live" | "stopped" | "failed";

export interface GoLiveState {
  state: GoLiveFact;
  error: string | null;
  reason: string | null;
  /** The platform the event named; `null` for an event without one. */
  platform?: string | null;
}

export interface StageFact {
  connected: boolean;
  obs: boolean;
  streaming: boolean;
  scene: string | null;
}

const TURN_MEMORY = 200;

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/** The observed facts, updated from bus events. */
export class Facts {
  /** Her voice channel per guild (normally one). */
  readonly voice = new Map<string, ContextKey>();
  readonly golive = new Map<string, GoLiveState>();
  /** The last Go Live state per guild, including `stopped` / `failed` (for waiters). */
  readonly goliveLast = new Map<string, GoLiveState>();
  stage: StageFact = { connected: false, obs: false, streaming: false, scene: null };
  song: string | null = null;
  /** The map she plays (`game.status`). */
  game: string | null = null;
  readonly #turns = new Map<TurnId, "running" | "done">();

  /** Applies one event; returns whether a fact changed. */
  apply(env: Envelope): boolean {
    if (is(Events.VoiceJoined, env) || is(Events.VoiceParticipants, env)) {
      const c = env.data.context;
      if (c.scope === null) return false;
      const before = this.voice.get(c.scope);
      if (before?.channel === c.channel && before.platform === c.platform) return false;
      this.voice.set(c.scope, { ...c, kind: "voice" });
      return true;
    }
    if (is(Events.VoiceLeft, env)) {
      const c = env.data.context;
      if (c.scope === null) return false;
      return this.voice.delete(c.scope);
    }
    if (is(Events.AgentTurnStarted, env)) {
      this.#turn(env.data.turn, "running");
      return false;
    }
    if (is(Events.AgentTurnCompleted, env)) {
      this.#turn(env.data.turn, "done");
      return true;
    }
    if (is(Events.GameStatus, env)) {
      const game = env.data.play?.title ?? null;
      if (game === this.game) return false;
      this.game = game;
      return true;
    }
    return this.#custom(env.type, env.data);
  }

  #custom(topic: string, payload: unknown): boolean {
    const data: JsonObject = isJsonObject(payload as never) ? (payload as JsonObject) : {};
    switch (topic) {
      case GOLIVE_TOPIC: {
        const state = data.state;
        if (state !== "starting" && state !== "live" && state !== "stopped" && state !== "failed") {
          return false;
        }
        const guild = str(data.guild) ?? "";
        const fact: GoLiveState = {
          state,
          error: str(data.error),
          reason: str(data.reason),
          platform: str(data.platform),
        };
        this.goliveLast.set(guild, fact);
        if (state === "stopped" || state === "failed") this.golive.delete(guild);
        else this.golive.set(guild, fact);
        return true;
      }
      case STAGE_STATUS_TOPIC: {
        if (data.connected !== true) {
          // Without the node the stream state is unknown: keep `streaming`, lose OBS.
          this.stage = { ...this.stage, connected: false, obs: false, scene: null };
          return true;
        }
        const obs = data.obs === true;
        this.stage = {
          connected: true,
          obs,
          // Without OBS the streaming state is unknown; keep the last one.
          streaming: obs ? data.streaming === true : this.stage.streaming,
          scene: str(data.scene),
        };
        return true;
      }
      case Events.SingCue.type: {
        const cue = parseSongCue(payload as never);
        if (cue?.state === "started") this.song = cue.title || cue.song;
        else if (cue?.state === "ended") this.song = null;
        else return false;
        return true;
      }
      default:
        return false;
    }
  }

  #turn(turn: TurnId, state: "running" | "done"): void {
    this.#turns.delete(turn);
    this.#turns.set(turn, state);
    while (this.#turns.size > TURN_MEMORY) {
      const oldest = this.#turns.keys().next().value;
      if (oldest === undefined) break;
      this.#turns.delete(oldest);
    }
  }

  /** The turn is known to be still running (started, not completed). */
  turnRunning(turn: TurnId): boolean {
    return this.#turns.get(turn) === "running";
  }

  /** Her voice channel (the last one joined when there are several). */
  voiceChannel(): ContextKey | null {
    let last: ContextKey | null = null;
    for (const c of this.voice.values()) last = c;
    return last;
  }

  /** Go Live is starting or live in some guild: that guild. */
  liveGuild(): string | null {
    for (const [guild, s] of this.golive) {
      if (s.state === "starting" || s.state === "live") return guild;
    }
    return null;
  }
}
