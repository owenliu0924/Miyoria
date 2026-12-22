// Her two capabilities: `journey.go`, her tool to set out or turn back when she decides to in a
// conversation, and `journey.post`, how a line of hers reaches the group's channel. The second is no
// tool: only the module asks for it, through the gate like anything she does by herself, and the sink
// reviews the text like every line of hers.

import { type Capability, CapabilityError, defineCapability } from "@miyoria/gate/actions";
import { type ContextKey, PlatformSinksKey } from "@miyoria/types";
import { z } from "zod";
import type { JourneyService } from "./service.js";
import type { JourneyStore } from "./store.js";
import { MAX_WALK_KM } from "./walk.js";

export const GO_TOOL = "journey_go";
export const POST_CAPABILITY = "journey.post";

const GoArgs = z.strictObject({
  where: z.enum(["walk", "north", "home"]),
  km: z.number().min(0.5).max(MAX_WALK_KM).nullish(),
});
type GoArgs = z.output<typeof GoArgs>;

export function goCapability(journey: Pick<JourneyService, "go" | "facts">): Capability {
  return defineCapability<GoArgs>({
    name: "journey.go",
    summary: "從她的小木屋出門走走,或往回走",
    risk: "low",
    args: GoArgs,
    permission: null,
    tool: {
      name: GO_TOOL,
      meta: { effect: "act", speed: "instant", group: "journey" },
      description:
        "你在雪地上真的要出門或回頭時用:walk = 出去走一小段,當天回家;north = 一直往北走,晚了就睡在外面,隔天接著走;home = 回頭回家。" +
        "走不走你自己決定,別人可以問、可以慫恿,你不想就不要。說話、直播的時候你先停著,忙完才會走。",
      properties: {
        where: { type: "string", enum: ["walk", "north", "home"], description: "要去哪裡" },
        km: {
          type: "number",
          description: `walk 時走多遠再回頭,公里(最多 ${MAX_WALK_KM},省略就 3)`,
        },
      },
      required: ["where"],
    },
    async execute({ where, km }) {
      const no = journey.go(where, km ?? null);
      if (no !== null) throw new CapabilityError(no);
      return {
        text: `好。${journey.facts()[0] ?? ""}不要說你已經走到哪或看到什麼,還沒發生。`,
        data: { where },
      };
    },
  }) as Capability;
}

const PostArgs = z.strictObject({ post: z.string().min(1).max(64) });
type PostArgs = z.output<typeof PostArgs>;

export function postCapability(store: Pick<JourneyStore, "settle">, where: ContextKey): Capability {
  return defineCapability<PostArgs>({
    name: POST_CAPABILITY,
    summary: "在群裡說她在雪地上碰到什麼,或說晚安",
    risk: "low",
    args: PostArgs,
    permission: null,
    scope: () => where.scope,
    async execute({ post }, ctx) {
      const sink = ctx.services.get(PlatformSinksKey)?.get(where.platform);
      if (!sink) throw new CapabilityError("no way to post there now");
      const taken = store.settle(post, "sent");
      if (taken === null) throw new CapabilityError("it was said already");
      // Unprompted: posted without a notification (`proactive`, see the Discord sink).
      const message = { text: taken.text, reply_to: null, proactive: true };
      await sink.send(where, message, ctx.signal);
      return { text: "說了", data: { post, kind: taken.kind } };
    },
  }) as Capability;
}
