// `@miyoria/play/moments`: a picture of this moment, which she offers someone now and then in a DM or
// in her room. `desk.ts` is the offer from her wish to the finished picture, `tool.ts` her tool,
// `card.ts` the card in Discord. The api starts it (`startMoments`), because it is the one that knows
// what she may put into a picture of a person; the offers themselves are the cards' (`@miyoria/play/cards`).

import { MomentButtonsKey, ReplySinkKey } from "@miyoria/commands";
import { CardMomentOffered } from "@miyoria/contracts/events";
import { actuatorsFor } from "@miyoria/gate/actions";
import { ToolRegistryKey, toolSession } from "@miyoria/llm/tools";
import { PictureCardsKey } from "@miyoria/play/cards";
import { errorMessage, interval, type ModuleContext } from "@miyoria/runtime/kernel";
import { StoreKey } from "@miyoria/store";
import {
  CharacterKey,
  CurrencyKey,
  DEFAULT_CHARACTER,
  DEFAULT_CURRENCY,
  Events,
  is,
  toTimestamp,
} from "@miyoria/types";
import { isPrivate, MomentDesk, type MomentDeskOptions } from "./desk.js";
import { MOMENT_TOOL, momentCapability } from "./tool.js";

export { MomentDesk, type MomentDeskOptions } from "./desk.js";
export { MOMENT_TOOL, momentCapability } from "./tool.js";

/** How often the open offers are looked at. */
const PASS_MS = 3_000;
/** How far back an offer that is still being drawn may be found after a restart. */
const RESUME_MS = 3 * 86_400_000;

export type StartMoments = Pick<MomentDeskOptions, "gallery" | "person" | "think" | "roomChanged">;

/** Starts the offers; everything ends with the module's signal. */
export function startMoments(ctx: ModuleContext, options: StartMoments): MomentDesk {
  const { services } = ctx;
  const desk = new MomentDesk({
    ...options,
    clock: ctx.clock,
    log: ctx.log,
    words: () => ({
      her: (services.get(CharacterKey) ?? DEFAULT_CHARACTER).pronoun,
      coin: services.get(CurrencyKey) ?? DEFAULT_CURRENCY,
    }),
    pictures: () => services.get(PictureCardsKey) ?? null,
    sink: () => services.get(ReplySinkKey) ?? null,
    run: (task) => ctx.spawn("moment", task),
  });
  ctx.provide(MomentButtonsKey, desk);
  const off = actuatorsFor(ctx).register(momentCapability(desk));
  ctx.signal.addEventListener("abort", off, { once: true });

  const events = ctx.subscribe([
    Events.PlatformMessageCreated.type,
    Events.AgentTurnCompleted.type,
  ]);
  ctx.spawn("moments.events", async () => {
    for await (const env of events) {
      if (is(Events.AgentTurnCompleted, env)) {
        desk.turnOver(env.data.turn, env.data.text);
      } else if (is(Events.PlatformMessageCreated, env)) {
        const { author, id, self } = env.data;
        if (self === true) desk.said(id);
        else if (!author.is_bot && isPrivate(id.context)) {
          // Her tool is there for this conversation from now on.
          const may = await desk.mayOffer(author.account, id.context).catch(() => false);
          if (may)
            services.get(ToolRegistryKey)?.loaded.load(toolSession(id.context), [MOMENT_TOOL]);
        }
      }
    }
  });

  ctx.spawn("moments", async (signal) => {
    let resumed = false;
    for await (const _ of interval(PASS_MS, signal)) {
      try {
        const store = services.get(StoreKey);
        if (
          !resumed &&
          store?.events !== undefined &&
          services.get(PictureCardsKey) !== undefined
        ) {
          resumed = true;
          const since = toTimestamp(ctx.clock.now() - RESUME_MS);
          const { type } = CardMomentOffered;
          const rows = await store.events.query({ types: [type], since, limit: 200 });
          desk.resume(rows.map((r) => r.envelope.data as { moment: string; person: string }));
        }
        await desk.pass(signal);
      } catch (error) {
        ctx.log.warn({ err: errorMessage(error) }, "moments: cannot look at the open offers");
      }
    }
  });
  return desk;
}
