// The two buttons of the card on which she offers someone a picture of this moment
// (`@miyoria/play/moments` posts it). There is no command for it, only she starts one; the buttons
// belong to `/me card`, whose permission is the one for having cards at all.

import type { ServiceLookup } from "@miyoria/runtime/kernel";
import { serviceKey } from "@miyoria/types";
import {
  type AnyComponentRoute,
  type ComponentInvocation,
  ComponentResult,
  defineRoute,
} from "./components.js";
import { notice } from "./reply.js";

export const MOMENT_ROUTES = { draw: "me:moment:draw", no: "me:moment:no" } as const;

/** Who answers the buttons. */
export interface MomentButtons {
  /** A press on the offer `id`: `draw` pays for it, else it is turned down. */
  press(inv: ComponentInvocation, id: string, draw: boolean): Promise<ComponentResult>;
}

export const MomentButtonsKey = serviceKey<MomentButtons>("MomentButtons");

/** An offer's id as a button carries it, or `null`. */
function idOf(params: readonly string[]): string | null {
  const [id, ...rest] = params;
  return id !== undefined && rest.length === 0 && /^[\w-]{1,64}$/.test(id) ? id : null;
}

export function momentRoutes(services: ServiceLookup): AnyComponentRoute[] {
  const route = (name: string, draw: boolean) =>
    defineRoute<string>({
      route: name,
      parse: idOf,
      ephemeral: true,
      handle: (inv, id) =>
        services.get(MomentButtonsKey)?.press(inv, id, draw) ??
        ComponentResult.reply(notice("warn", "這個功能現在不能用。")),
    });
  return [route(MOMENT_ROUTES.draw, true), route(MOMENT_ROUTES.no, false)];
}
