// Her tool `draw_this_moment`: she wants to keep a moment with someone as a picture. It only leaves
// the wish with the desk, so it never holds up her reply; the offer comes after her words.
//
// It is not among the tools every conversation has: a DM or her room gets it once she may offer that
// person one (`index.ts` loads it there). A session's tools are only taken away when it is compacted,
// so the tool itself says no when it is not the time any more.

import { type Capability, CapabilityError, defineCapability } from "@miyoria/gate/actions";
import { newId, type Principal, type TurnId } from "@miyoria/types";
import { z } from "zod";
import { isPrivate, type MomentDesk } from "./desk.js";

export const MOMENT_TOOL = "draw_this_moment";

const Args = z.strictObject({ scene: z.string().trim().min(1).max(300) });
type Args = z.output<typeof Args>;

const ONLY_TWO = "這只能在私訊或你的房間裡,對正在跟你說話的人用";

function whyNot(principal: Principal): string | null {
  const { context, requester } = principal;
  return context === null || requester === null || !isPrivate(context) ? ONLY_TWO : null;
}

export function momentCapability(desk: Pick<MomentDesk, "wish">): Capability {
  return defineCapability<Args>({
    name: "cards.draw_moment",
    summary: "想把和對方的這一刻畫下來(他自己決定要不要)",
    risk: "medium",
    args: Args,
    permission: null,
    limits: { per_day: 50, per_person_per_day: 5, cooldown_ms: 0 },
    tool: {
      name: MOMENT_TOOL,
      meta: { effect: "say", speed: "instant", group: "image" },
      description:
        "你和正在跟你說話的這個人之間,剛剛有一刻你真的想留下來(好笑的、感動的、說好的事),你想把它畫成一張圖時用。" +
        "很少用,而且只有你自己想畫的時候才用:他叫你畫就不要用,照你的個性回他,你想畫的時候才會畫。" +
        "照常把你的話說完,你的話下面會自己出現一個按鈕,他要不要由他決定;不要推銷,不要提價錢,也不要催他。",
      properties: {
        scene: {
          type: "string",
          description: "你想畫的那一幕,用你自己的話寫:你在哪裡、手上在做什麼、什麼表情",
        },
      },
      required: ["scene"],
    },
    check: (_args, principal) => whyNot(principal),
    target: (_args, principal) => principal.requester,
    async execute({ scene }, { principal, request }) {
      const { context, requester } = principal;
      if (context === null || requester === null) throw new CapabilityError(ONLY_TWO);
      const turn = request.turn ?? (newId() as TurnId);
      if (request.turn === null || !(await desk.wish(requester, context, scene, turn))) {
        return {
          text: "現在不是畫的時候,這次就算了。不要跟他提這件事,照常聊。",
          data: { offered: false },
        };
      }
      return {
        text: "記下了。你的話說完以後,下面會出現按鈕。不要解釋按鈕,也不要說已經畫好了。",
        data: { offered: true },
      };
    },
  }) as Capability;
}
