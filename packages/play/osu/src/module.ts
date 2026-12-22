import { actuatorsFor } from "@miyoria/gate/actions";
import {
  defineManifest,
  errorMessage,
  HEALTHY,
  type Health,
  interval,
  type Module,
  type ModuleContext,
} from "@miyoria/runtime/kernel";
import {
  ActivityManagerKey,
  EventLogKey,
  Events,
  ModerationKey,
  type PromptContributors,
  PromptContributorsKey,
} from "@miyoria/types";
import { TestMode } from "./client.js";
import { OsuConfigSchema } from "./config.js";
import { Mirror } from "./mirror.js";
import { OsuPlayer } from "./player.js";
import { OsuPrompt, PROMPT_KEY } from "./prompt.js";
import { osuCapabilities } from "./tools.js";

const POLL_MS = 1_000;
/** With nothing of hers going on, test mode is only looked at this often. */
const IDLE_EVERY = 15;

/** The source of what happens in her game; the arbiter lets it ask for the mic. */
export const OSU_SOURCE = "play.osu";
export const OSU_KEY = "osu:play";
const BUCKET = {
  op: "append-self",
  writer: "osu_play",
  owner: "osu",
  untrusted: true,
  max_entries: 4,
} as const;

/**
 * Module `osu`: she plays osu! through osu-rl's test mode, which plays from the picture alone in an
 * offline build of the game. She picks maps or takes requests (`osu_find`, `osu_play`, `osu_stop`),
 * and what happens in a play reaches her as Observations that ask for the mic, so she talks while
 * she plays. `game.status` carries how it goes to her activity and the stream.
 */
export class OsuModule implements Module {
  static readonly ID = "osu";
  readonly manifest = defineManifest(OsuModule.ID, "osu!", {
    icon: "gamepad-2",
    category: "play",
    description: "She plays osu!: her own picks and requests, and she talks while she plays",
    optional: ["facts", "moderation", "activity", "actions", "agent", "arbiter"],
    configSchema: OsuConfigSchema,
  });
  readonly #fetch: typeof fetch | undefined;
  #running: { game: TestMode; undo: (() => void)[]; prompts: PromptContributors | null } | null =
    null;

  /** `fetch`: replaced by tests. */
  constructor(options: { fetch?: typeof fetch } = {}) {
    this.#fetch = options.fetch;
  }

  async start(ctx: ModuleContext): Promise<void> {
    const config = ctx.config(OsuConfigSchema);
    const { services } = ctx;
    let revision = 0;
    let shown = false;
    const game = new TestMode(config.url, config.timeout_ms, this.#fetch);
    const player = new OsuPlayer({
      config,
      game,
      mirror: new Mirror(config.mirror, config.timeout_ms, this.#fetch),
      now: () => ctx.clock.now(),
      tell: (summary) => {
        // Seconds since the epoch: it only goes up, across restarts too.
        revision = Math.max(Math.floor(ctx.clock.now() / 1000), revision + 1);
        try {
          services.get(EventLogKey)?.observe(
            {
              source: OSU_SOURCE,
              silent: false,
              salience: "notable",
              attention_key: OSU_KEY,
              revision,
              summary,
              addressed_to_her: false,
              from: null,
              context: null,
            },
            { buckets: [BUCKET] },
          );
        } catch (error) {
          ctx.log.warn({ err: errorMessage(error) }, "cannot tell her about the game");
        }
      },
      status: (play) => {
        if (play === null && !shown) return;
        shown = play !== null;
        ctx.publish(Events.GameStatus, { game: "osu", play });
      },
      allowed: (title) =>
        services.get(ModerationKey)?.screen({ path: "other", visible: title }).ok ?? true,
    });
    const actuators = actuatorsFor(ctx);
    const activity = () => services.get(ActivityManagerKey)?.snapshot() ?? null;
    const undo = osuCapabilities({ player, config, activity }).map((c) => actuators.register(c));
    const prompts = services.get(PromptContributorsKey) ?? null;
    prompts?.register(new OsuPrompt(player));
    this.#running = { game, undo, prompts };
    ctx.spawn("poll", async (signal) => {
      let tick = 0;
      for await (const _ of interval(POLL_MS, signal)) {
        if (!player.active && tick++ % IDLE_EVERY !== 0) continue;
        await player.poll(signal);
      }
    });
  }

  async health(): Promise<Health> {
    try {
      await this.#running?.game.state(AbortSignal.timeout(3_000));
      return HEALTHY;
    } catch (error) {
      return { status: "degraded", reason: errorMessage(error) };
    }
  }

  async stop(): Promise<void> {
    const running = this.#running;
    this.#running = null;
    for (const off of running?.undo ?? []) off();
    running?.prompts?.unregister(PROMPT_KEY);
  }
}
