// Her world on the API (`JourneyKey` of `@miyoria/play/journey`): one journey for everybody, public;
// a member also learns which things are theirs and may give her one for the road. A giver is named by
// the public gift list's rule (`gift-routes.ts`): not when they left the boards or were forgotten,
// 匿名 when their name does not pass. A person's id never leaves this file.

import type { Journey, JourneyHomeThing, MemberJourney } from "@miyoria/contracts/api";
import { EconomyKey, FreeGiftsKey, STRANGER } from "@miyoria/economy";
import { type Picture, PictureCardsKey } from "@miyoria/play/cards";
import {
  type GiftRefusal,
  JOURNEY_REF,
  JourneyKey,
  type JourneyService,
} from "@miyoria/play/journey";
import { errorMessage, getLogger } from "@miyoria/runtime/kernel";
import { IdentityStoreKey } from "@miyoria/store";
import { accountRefString, type PersonId, safeName } from "@miyoria/types";
import { os } from "./contract.js";
import { ApiError } from "./errors.js";
import { houseGifts } from "./gift-routes.js";
import { loadMember, type MemberContext } from "./member.js";
import { imageOf } from "./picture-routes.js";
import { param, type Route } from "./route.js";
import type { ApiContext, ApiState } from "./state.js";

const log = getLogger("api.journey");

const HIDDEN_NAME = "匿名";
/** What she keeps of someone's presents is looked up among this many. */
const MINE = 100;

const REFUSED: Readonly<Record<GiftRefusal, number>> = {
  unknown: 404,
  coming_home: 409,
  given: 409,
  taken: 409,
};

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

/** The shown names of `people`; who is not to be named is not in it. */
async function namesOf(
  state: ApiState,
  people: ReadonlySet<PersonId>,
): Promise<Map<PersonId, string>> {
  const out = new Map<PersonId, string>();
  const economy = state.optional(EconomyKey);
  const identity = state.optional(IdentityStoreKey);
  if (people.size === 0 || !economy || !identity) return out;
  try {
    const left = await economy.offBoard();
    for (const person of people) {
      if (left.has(person)) continue;
      const [account] = await identity.accountsOf(person);
      if (account === undefined) continue;
      const name = safeName(account.display_name);
      out.set(person, state.publicSide.passes(state, name) ? name : HIDDEN_NAME);
    }
  } catch (error) {
    log.warn({ error: errorMessage(error) }, "cannot tell who gave her what");
    return new Map();
  }
  return out;
}

/** The journey as `who` sees it; `null`: everybody. */
async function journeyOf(state: ApiState, who: MemberContext | null): Promise<Journey> {
  const v = service(state).view();
  const me = who?.person?.id ?? null;
  const yours = (person: PersonId | null) => person !== null && person === me;
  const names = await namesOf(
    state,
    new Set(v.home.flatMap((h) => (h.person === null ? [] : [h.person]))),
  );
  const presents = await houseGifts(state).catch((error: unknown) => {
    log.warn({ error: errorMessage(error) }, "cannot read the presents in her house");
    return [];
  });
  const mine = new Set(
    who === null || me === null || presents.length === 0
      ? []
      : (
          (await state
            .optional(FreeGiftsKey)
            ?.mine(who.account, MINE)
            .catch(() => [])) ?? []
        ).map((g) => g.id),
  );
  const home: JourneyHomeThing[] = [
    ...v.home.map((h) => ({
      id: h.id,
      name: h.name,
      at: h.at,
      by: h.person === null ? null : (names.get(h.person) ?? null),
      yours: yours(h.person),
    })),
    ...presents.map((g) => ({
      id: g.id,
      name: g.item,
      at: g.at,
      by: g.from,
      yours: mine.has(g.id),
    })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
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
    carrying: v.carrying.map((c) => ({ id: c.id, name: c.name, yours: yours(c.person) })),
    home,
  };
}

async function memberJourney(state: ApiState, who: MemberContext): Promise<MemberJourney> {
  const person = who.hidden ? null : (who.person?.id ?? null);
  const gift =
    person === null ? { can: false, why: STRANGER, things: [] } : service(state).offer(person);
  return { ...(await journeyOf(state, who)), gift };
}

export const journeyRpc = {
  mine: os.journey.mine.handler(async ({ context: { state, c } }) =>
    memberJourney(state, await loadMember(state, c)),
  ),
  gift: os.journey.gift.handler(async ({ input, context: { state, c } }) => {
    const who = await loadMember(state, c);
    if (who.person === null || who.hidden) throw new ApiError(403, STRANGER);
    const { id } = input.body;
    const given = service(state).give(who.person.id, id);
    if (!given.ok) throw new ApiError(REFUSED[given.reason], given.message);
    const actor = accountRefString(who.account);
    await state.auditAs(actor, "member.journey.gift", actor, { thing: id }, true);
    return memberJourney(state, who);
  }),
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
