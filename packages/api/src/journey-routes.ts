// Her world on the API (`JourneyKey` of `@miyoria/play/journey`): one journey for everybody, public;
// a member also learns which things are theirs. What people give her comes by the ordinary gifts
// (`gift-routes.ts`); the things of the journey are those gifts, screened and with their giver named
// as on the public gift list. A person's id never leaves this file.

import type { Journey, JourneyHomeThing } from "@miyoria/contracts/api";
import { FreeGiftsKey, type HouseGift } from "@miyoria/economy";
import { type Picture, PictureCardsKey } from "@miyoria/play/cards";
import { JOURNEY_REF, JourneyKey, type JourneyService } from "@miyoria/play/journey";
import { errorMessage, getLogger } from "@miyoria/runtime/kernel";
import type { HouseThing } from "@miyoria/types";
import { os } from "./contract.js";
import { ApiError } from "./errors.js";
import { shownGift } from "./gift-routes.js";
import { loadMember, type MemberContext } from "./member.js";
import { imageOf } from "./picture-routes.js";
import { param, type Route } from "./route.js";
import type { ApiContext, ApiState } from "./state.js";

const log = getLogger("api.journey");

const service = (state: ApiState): JourneyService => state.service(JourneyKey, "journey module");

/** The newest approved picture of each find, by the find's id. */
function pictures(state: ApiState): Map<string, Picture> {
  const all = state.optional(PictureCardsKey)?.about(JOURNEY_REF) ?? [];
  return new Map(
    all.flatMap((p) =>
      p.state === "approved" && p.about !== null
        ? [[p.about.slice(JOURNEY_REF.length), p] as const]
        : [],
    ),
  );
}

async function giftsIn(state: ApiState): Promise<HouseGift[]> {
  try {
    return (await state.optional(FreeGiftsKey)?.house()) ?? [];
  } catch (error) {
    log.warn({ error: errorMessage(error) }, "cannot read what is in her house");
    return [];
  }
}

/** The journey as `who` sees it; `null`: everybody. */
async function journeyOf(state: ApiState, who: MemberContext | null): Promise<Journey> {
  const v = service(state).view();
  const me = who?.person?.id ?? null;
  const things = new Map(
    (await giftsIn(state)).flatMap((g) => {
      const shown = shownGift(state, g);
      const yours = g.person !== null && g.person === me;
      return shown === null
        ? []
        : [
            [
              g.id,
              { id: g.id, name: shown.item, form: g.form, at: shown.at, by: shown.from, yours },
            ] as const,
          ];
    }),
  );
  const shownOf = (list: readonly HouseThing[]): JourneyHomeThing[] =>
    list.flatMap((t) => things.get(t.id) ?? []);
  const drawn = pictures(state);
  return {
    place: v.place,
    km: v.km,
    walking: v.walking,
    heading: v.heading,
    km_per_hour: v.km_per_hour,
    next_km: v.next_km,
    at: v.at,
    sleeping: v.sleeping,
    pause: v.pause,
    forest_km: v.forest_km,
    today_km: v.today_km,
    finds: v.finds.map((f) => {
      const picture = drawn.get(f.id);
      return {
        id: f.id,
        km: f.km,
        title: f.title,
        at: f.at,
        said: f.said,
        picture: picture === undefined ? null : `/api/public/journey/${f.id}/image?v=${picture.id}`,
      };
    }),
    unknown: v.unknown,
    diary: v.diary,
    carrying: shownOf(v.carrying).map(({ id, name, yours }) => ({ id, name, yours })),
    home: shownOf(v.home),
  };
}

export const journeyRpc = {
  mine: os.journey.mine.handler(async ({ context: { state, c } }) =>
    journeyOf(state, await loadMember(state, c)),
  ),
};

/** What everybody last saw, and when: built at most once per `cache_secs`. */
const held = new WeakMap<ApiState, { at: number; value: Journey }>();

/** Counts a public request against its client's limit. */
function admit(state: ApiState, c: ApiContext): void {
  const wait = state.publicSide.admit(state.publicSide.client(c));
  if (wait !== null) throw ApiError.tooMany(wait);
}

export const journeyPublicRpc = {
  view: os.journeyPublic.view.handler(async ({ context }) => {
    const { state, c } = context;
    const { config } = state.publicSide;
    admit(state, c);
    context.resHeaders?.set("cache-control", `public, max-age=${Math.ceil(config.cache_secs)}`);
    context.resHeaders?.set("x-content-type-options", "nosniff");
    const now = state.now();
    const hit = held.get(state);
    if (hit && now - hit.at < config.cache_secs * 1000) return hit.value;
    const value = await journeyOf(state, null);
    held.set(state, { at: now, value });
    return value;
  }),
};

/** Her drawing of a thing she found, for anyone; none while the public side is off. */
export function journeyImageRoutes(state: ApiState): Route[] {
  if (!state.publicSide.config.enabled) return [];
  return [
    {
      method: "GET",
      path: "/api/public/journey/:id/image",
      public: true,
      handler: async (c) => {
        admit(state, c);
        const cards = state.optional(PictureCardsKey);
        const picture = pictures(state).get(param(c, "id"));
        if (!cards || picture === undefined) throw ApiError.notFound("沒有這張圖");
        return imageOf(cards, picture, false);
      },
    },
  ];
}
