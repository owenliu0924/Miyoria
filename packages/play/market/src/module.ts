// Module `market` (docs/archive/design/v5-play.md §4.5, §11.4): the owner of the `market` plugin's tables.
// It puts `[modules.market]` in force, per Space (`placeConfig`: the channel, the day, the time and
// the time zone may differ per server), and provides `MarketKey` (`Markets`: each Space's
// `MarketService`, the lottery, its view and the owner's controls; `markets.ts`) and
// `SongPriorityKey` (the song priority ticket the singer asks for, the same everywhere). Coins go
// through `MarketWalletKey`, which the economy provides; without it nothing that costs anything
// goes through.
//
// It posts in Discord through the platform's `ReplySink` (the lottery's week and its draw, each
// with its picture from `PicturesKey` above the text when one can be drawn), registers
// `/me lottery` and `/game lottery` with the routes of those notices' buttons, and runs one pass at
// start and every `TICK_MS`: what is due is drawn or settled then, from the times in its tables.
// She hears of a draw as a note she may react to, like the cards' notes.

import { CommandMount, type CommandReply, ReplySinkKey } from "@miyoria/commands";
import { PeopleDirectoryKey } from "@miyoria/heart/person";
import {
  defineManifest,
  errorMessage,
  interval,
  type Module,
  type ModuleCard,
  type ModuleContext,
  placeConfig,
} from "@miyoria/runtime/kernel";
import { StoreKey } from "@miyoria/store";
import {
  type Clock,
  type ContextKey,
  EventLogKey,
  HandleDirectoryKey,
  MarketWalletKey,
  type PersonId,
  PicturesKey,
  PlacesKey,
  SongPriorityKey,
  SongTicketsKey,
  type SpaceRef,
  serviceKey,
} from "@miyoria/types";
import { marketCard } from "./card.js";
import { registerCommands, unregisterCommands } from "./commands.js";
import { MarketConfigSchema } from "./config.js";
import { MarketRegistry, type Markets, type SharedMarketDeps } from "./markets.js";
import { marketTables } from "./store.js";

/** The market of each Space (`Markets.of(space)`), and the song priority ticket. */
export const MarketKey = serviceKey<Markets>("Market");

/** How often the pass runs. */
export const TICK_MS = 30_000;
/** Her working-context bucket for the market, and how many notes it keeps. */
const WRITER = "market";
const MAX_ENTRIES = 4;

export interface MarketModuleOptions {
  /** Replaces the module context's clock (tests). */
  clock?: Clock;
  /** Replaces the system CSPRNG (tests). */
  randomInt?: (n: number) => number;
  /** How often the pass runs; default `TICK_MS`. */
  tickMs?: number;
}

export class MarketModule implements Module {
  static readonly ID = "market";
  readonly manifest = defineManifest(MarketModule.ID, "Market", {
    icon: "ticket",
    category: "play",
    description: "The weekly market: the song priority ticket and a weekly lottery",
    optional: ["economy", "heart", "commands"],
    configSchema: MarketConfigSchema,
  });
  readonly #options: MarketModuleOptions;
  #mount: CommandMount | null = null;
  /** The running markets and their clock, for the card on the panel. */
  #running: { markets: MarketRegistry; clock: Clock } | null = null;

  constructor(options: MarketModuleOptions = {}) {
    this.#options = options;
  }

  async start(ctx: ModuleContext): Promise<void> {
    const placed = placeConfig(ctx, MarketConfigSchema);
    const store = ctx.services.get(StoreKey);
    if (store === undefined) {
      ctx.log.warn("no store: no market");
      return;
    }
    const tables = store.plugin(marketTables);
    const places = ctx.services.get(PlacesKey) ?? null;
    const clock = this.#options.clock ?? ctx.clock;
    const shared: SharedMarketDeps = {
      wallet: () => ctx.services.get(MarketWalletKey) ?? null,
      now: () => clock.now(),
      isSelf: (account) => ctx.services.get(PeopleDirectoryKey)?.isSelf(account) ?? false,
      tell: (summary, key, person) => tell(ctx, summary, key, person),
      log: ctx.log,
      pictures: () => ctx.services.get(PicturesKey) ?? null,
      songTickets: () => ctx.services.get(SongTicketsKey) ?? null,
      ...(this.#options.randomInt === undefined ? {} : { randomInt: this.#options.randomInt }),
    };
    const markets = new MarketRegistry({
      shared,
      store: tables,
      config: placed,
      places,
      post: (space, channel, reply) => post(ctx, space, channel, reply),
    });
    ctx.provide(MarketKey, markets);
    ctx.provide(SongPriorityKey, markets.songPriority);
    this.#running = { markets, clock };
    this.#mount = new CommandMount(
      "market",
      (registry) => registerCommands(registry, (context) => markets.at(context)),
      unregisterCommands,
    );
    this.#mount.attach(ctx);
    const every = this.#options.tickMs ?? TICK_MS;
    ctx.spawn("pass", async (signal) => {
      const pass = async () => {
        try {
          await markets.tick(signal);
        } catch (error) {
          ctx.log.warn({ err: errorMessage(error) }, "market: the pass failed");
        }
      };
      await pass();
      for await (const _ of interval(every, signal)) await pass();
    });
  }

  /** The primary Space's lottery this week (`card.ts`); nothing without a store. */
  async card(): Promise<ModuleCard> {
    const running = this.#running;
    if (running === null) return { facts: [] };
    const { markets, clock } = running;
    const service = markets.of(null);
    if (service === null) return { facts: [] };
    return marketCard(await service.lotteryView(null), clock.now());
  }

  async stop(): Promise<void> {
    this.#running = null;
    this.#mount?.detach();
    this.#mount = null;
  }
}

/**
 * Posts a notice in a channel of `space`, through its platform's sink; its message id, or `null`
 * (logged) when it could not. Without a Space (no identity) the one server's channel, on the
 * platform the sink is.
 */
async function post(
  ctx: ModuleContext,
  space: SpaceRef | null,
  channel: string,
  reply: CommandReply,
): Promise<string | null> {
  const sink = ctx.services.get(ReplySinkKey);
  if (!sink?.sendCard) {
    ctx.log.info({ channel }, "market: no platform to post in");
    return null;
  }
  const context: ContextKey =
    space === null
      ? { platform: sink.platform, scope: null, channel, kind: "channel" }
      : { platform: space.platform, scope: space.external_id, channel, kind: "channel" };
  if (sink.platform !== context.platform) {
    ctx.log.info({ channel, platform: context.platform }, "market: no sink for that platform");
    return null;
  }
  try {
    const sent = await sink.sendCard(context, reply);
    return sent.id;
  } catch (error) {
    ctx.log.warn({ err: errorMessage(error), channel }, "market: cannot post a notice");
    return null;
  }
}

/** Something she hears, as a note she may react to: an observation, not silent, once per key. */
function tell(ctx: ModuleContext, summary: string, key: string, person: PersonId | null): void {
  const handle =
    person === null ? null : (ctx.services.get(HandleDirectoryKey)?.ofPerson(person) ?? null);
  ctx.services.get(EventLogKey)?.observe(
    {
      source: "market",
      silent: false,
      salience: "notable",
      attention_key: key,
      revision: 1,
      summary,
      addressed_to_her: false,
      from: handle,
      context: null,
    },
    {
      buckets: [
        {
          op: "append-self",
          writer: WRITER,
          owner: MarketModule.ID,
          untrusted: true,
          max_entries: MAX_ENTRIES,
        },
      ],
      person: handle,
    },
  );
}
