import { actuatorsFor } from "@miyoria/gate/actions";
import {
  defineManifest,
  errorMessage,
  interval,
  type Module,
  type ModuleCard,
  type ModuleContext,
} from "@miyoria/runtime/kernel";
import { StoreKey } from "@miyoria/store";
import {
  ActivityManagerKey,
  type ActivitySnapshot,
  type ContextKey,
  isLive,
  LifeLogKey,
  Principals,
  type PromptContributors,
  PromptContributorsKey,
  runningActivity,
  serviceKey,
} from "@miyoria/types";
import { JourneyConfigSchema } from "./config.js";
import { JourneyPrompt, PROMPT_KEY } from "./prompt.js";
import { type Found, JourneyService } from "./service.js";
import { journeyTables } from "./store.js";
import { goCapability, POST_CAPABILITY, postCapability } from "./tool.js";
import type { Busy } from "./walk.js";
import { JourneyWriterKey } from "./writer.js";

export const JourneyKey = serviceKey<JourneyService>("Journey");

/** How often she is carried on, and how often she is asked for a word or a choice. */
export const WALK_EVERY_MS = 10_000;
export const THINK_EVERY_MS = 20_000;

/** What holds her: she is live, sings or plays, or is in voice (on the way in and out too). */
export function busyOf(snapshot: ActivitySnapshot): Busy | null {
  const doing = runningActivity(snapshot)?.type;
  if (isLive(snapshot) || doing === "singing" || doing === "game") return "live";
  return snapshot.presence.type === "none" ? null : "talking";
}

/** `platform:scope:channel`, a server's text channel; `null`: anything else. */
export function channelOf(text: string): ContextKey | null {
  const [, platform, scope, channel] = /^([^:\s]+):([^:\s]+):([^:\s]+)$/.exec(text) ?? [];
  if (platform === undefined || scope === undefined || channel === undefined) return null;
  return scope === "dm" ? null : { platform, scope, channel, kind: "channel" };
}

/** Id of a find in her life log, and what a picture of it is `about` (`@miyoria/play/cards`). */
export const JOURNEY_REF = "journey:";

/** What her life log says of a find. */
export const lifeLine = (f: Pick<Found, "km" | "title" | "said">): string =>
  `雪地上離家 ${f.km} 公里碰到${f.title}${f.said === null ? "" : `:${f.said}`}`;

/**
 * Module `journey`: the snowfield she lives in, one for everybody. When she is free she may walk; the
 * program owns where she is, how far, and what lies there, she decides whether to go and what she says
 * (`JourneyWriterKey`, the api's). It provides `JourneyKey` for the page's routes.
 */
export class JourneyModule implements Module {
  static readonly ID = "journey";
  readonly manifest = defineManifest(JourneyModule.ID, "Journey", {
    icon: "globe",
    category: "play",
    description:
      "Her snowfield: she walks when she is free, finds things, writes a line a day; people give her something for the road",
    optional: ["activity", "actions", "mind", "agent"],
    configSchema: JourneyConfigSchema,
  });
  #undo: (() => void)[] = [];
  #journey: JourneyService | null = null;

  async start(ctx: ModuleContext): Promise<void> {
    const config = ctx.config(JourneyConfigSchema);
    const { services } = ctx;
    const store = services.get(StoreKey)?.plugin(journeyTables);
    if (store === undefined) {
      ctx.log.warn("no store: no journey");
      return;
    }
    const where = config.channel === "" ? null : channelOf(config.channel);
    if (config.channel !== "" && where === null) {
      ctx.log.warn("[modules.journey] channel is not `platform:scope:channel`: she posts nothing");
    }
    const actuators = actuatorsFor(ctx);
    const writer = () => services.get(JourneyWriterKey) ?? null;
    const journey = new JourneyService(store, {
      config: where === null ? { ...config, channel: "" } : config,
      clock: ctx.clock,
      log: ctx.log,
      busy: () => {
        const snapshot = services.get(ActivityManagerKey)?.snapshot();
        return snapshot === undefined ? undefined : busyOf(snapshot);
      },
      writer,
      post: async (post) => {
        const outcome = await actuators.invoke({
          principal: Principals.self(null),
          capability: POST_CAPABILITY,
          args: { post: post.id },
          why: "在雪地上走的那天",
          turn: null,
        });
        if (outcome.status === "failed") {
          ctx.log.warn({ kind: post.kind, err: outcome.error }, "journey: could not say it");
        }
        return outcome.status === "done" ? "sent" : "held";
      },
      onFind: (found) =>
        services.get(LifeLogKey)?.record({
          id: `${JOURNEY_REF}${found.id}`,
          activity: "journey",
          what: lifeLine(found),
          at: found.at,
          minutes: null,
          capability: null,
        }),
    });
    journey.sync();
    this.#journey = journey;
    ctx.provide(JourneyKey, journey);
    this.#undo = [actuators.register(goCapability(journey))];
    if (where !== null) this.#undo.push(actuators.register(postCapability(store, where)));
    const prompts: PromptContributors | undefined = services.get(PromptContributorsKey);
    prompts?.register(
      new JourneyPrompt(
        journey,
        async () => (await writer()?.presents()) ?? [],
        () => ctx.clock.now(),
      ),
    );
    this.#undo.push(() => prompts?.unregister(PROMPT_KEY));
    // Apart from what she thinks: a slow model must not hold up what she is busy with.
    const every = (name: string, ms: number, run: (signal: AbortSignal) => unknown) =>
      ctx.spawn(name, async (signal) => {
        for await (const _ of interval(ms, signal)) {
          try {
            await run(signal);
          } catch (error) {
            if (!signal.aborted) ctx.log.warn({ err: errorMessage(error) }, `journey: ${name}`);
          }
        }
      });
    every("walk", WALK_EVERY_MS, () => journey.sync());
    every("think", THINK_EVERY_MS, (signal) => journey.think(signal));
  }

  async card(): Promise<ModuleCard> {
    if (this.#journey === null) return { facts: [] };
    const v = this.#journey.view();
    return {
      facts: [
        { label: "離家", value: v.km, unit: "公里" },
        { label: "今天走了", value: v.today_km, unit: "公里" },
        { label: "碰過的東西", value: v.finds.length, unit: "樣" },
      ],
    };
  }

  async stop(): Promise<void> {
    this.#journey = null;
    for (const off of this.#undo.splice(0)) off();
  }
}
