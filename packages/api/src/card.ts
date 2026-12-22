// Her relationship cards (她發給你的卡) on the API, not sold any more (the picture cards are
// `picture-routes.ts`): those of the cards plugin (`CardsKey`: bought, or given free for a new tier
// or as a keepsake), and the member cards of before it, kept exactly as they were (owner decision:
// 舊卡保持原樣).
//
// * `GET /api/public/card/{serial}`: anyone may check a code; unknown, deleted and malformed serials
//   get the same 404. The check of a card of the plugin also lists the titles its holder made
//   public (`cards_titles.public`); a private title is never on it.
//
// A card holds what the member page showed, in words, the frame they chose, and the parts drawn
// onto it: it is built field by field from the stored snapshot, so a field added to the snapshot
// stays private until named here.

import type { CardPart, IssuedCard, PublicCard } from "@miyoria/contracts/api";
import { type CardRecord, CardsKey, portraitPose } from "@miyoria/play/cards";
import { errorMessage, getLogger } from "@miyoria/runtime/kernel";
import { type MemberCardRecord, MemberCardStoreKey } from "@miyoria/store";
import { type AccountRef, isJsonObject, type JsonValue, type PersonId } from "@miyoria/types";
import { os } from "./contract.js";
import { ApiError } from "./errors.js";
import type { ApiContext, ApiState } from "./state.js";

const log = getLogger("api.card");

/** Cards an export lists at most. */
const MAX_EXPORTED = 1_000;
const NO_SUCH_CARD = "這張卡不存在或已經作廢";

// ---- serials --------------------------------------------------------------------------------

const MAX_SERIAL_INPUT = 64;

function formatSerial(body: string): string {
  return `MYR-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
}

/**
 * The canonical serial of what someone typed or scanned, `null` when it cannot be one: any case,
 * dashes and spaces optional, and the letters Crockford reads as digits (I, L as 1, O as 0).
 */
export function normalizeSerial(input: string): string | null {
  if (input.length > MAX_SERIAL_INPUT) return null;
  const flat = input.toUpperCase().replace(/[\s-]/g, "");
  if (!flat.startsWith("MYR")) return null;
  const body = flat.slice(3).replace(/[IL]/g, "1").replace(/O/g, "0");
  if (!/^[0-9A-HJKMNP-TV-Z]{12}$/.test(body)) return null;
  return formatSerial(body);
}

// ---- cards as the API shows them --------------------------------------------------------------

const text = (v: JsonValue | undefined): string | null => (typeof v === "string" ? v : null);

function fieldsOf(v: JsonValue | undefined): IssuedCard["fields"] {
  if (!Array.isArray(v)) return [];
  const out: IssuedCard["fields"] = [];
  for (const f of v) {
    if (!isJsonObject(f)) continue;
    const label = text(f.label);
    const body = text(f.text);
    if (label !== null && body !== null) out.push({ label, text: body });
  }
  return out;
}

/** An older member card as it may leave, or `null` when the snapshot is not one. */
function olderCard(r: MemberCardRecord): IssuedCard | null {
  const s = r.snapshot;
  const name = text(s.name);
  const pose = text(s.pose);
  const number = s.number;
  if (name === null || pose === null || typeof number !== "number" || !Number.isInteger(number)) {
    return null;
  }
  return {
    serial: r.serial,
    issued_at: r.issued_at,
    name,
    avatar_url: text(s.avatar_url),
    number,
    call_name: text(s.call_name),
    relationship: text(s.relationship),
    affinity: text(s.affinity),
    trust: text(s.trust),
    familiarity: text(s.familiarity),
    public_feeling: text(s.public_feeling),
    // Cards from before she wrote on them have none of these.
    line: text(s.line),
    stamp: text(s.stamp),
    fields: fieldsOf(s.fields),
    pose,
    // Cards from before frames have none.
    frame: text(s.frame),
    foil: s.foil === true,
    voided_at: text(s.voided_at),
    rarity: null,
    parts: [],
    expression: null,
  };
}

/** Someone she has not met reads as before: no relationship on the card at all. */
const STRANGER_TIER = "陌生人";

/** A daily card as it may leave: its words, the parts drawn onto it and her expression. */
export function dailyCard(c: CardRecord): IssuedCard {
  const r = c.relationship;
  const known = r.tier !== STRANGER_TIER;
  const parts: CardPart[] = c.parts
    .filter((p) => !p.blank)
    .map((p) => ({ id: p.id, slot: p.slot, name: p.name, rarity: p.rarity }));
  return {
    serial: c.serial,
    issued_at: c.created_at,
    name: c.face.name,
    avatar_url: c.face.avatar_url,
    number: c.face.number,
    call_name: c.face.call_name,
    relationship: known ? r.tier_label : null,
    affinity: known ? r.closeness : null,
    trust: known ? r.trust : null,
    familiarity: known ? r.familiarity : null,
    public_feeling: known ? r.public_feeling : null,
    line: c.face.line,
    stamp: c.face.stamp,
    fields: c.face.fields,
    // Her picture until the rendered one exists: the fixed portrait nearest her expression.
    pose: portraitPose(c.expression.id),
    frame: c.frame,
    foil: c.foil,
    voided_at: null,
    rarity: c.rarity,
    parts,
    expression: c.expression.name,
    kind: c.kind,
  };
}

/** Their relationship cards, newest first: the plugin's, then the older ones. */
export async function cardsOf(
  state: ApiState,
  accounts: readonly AccountRef[],
  person: PersonId | null,
): Promise<IssuedCard[]> {
  const cards = state.optional(CardsKey);
  const daily = cards && person ? cards.cards(person, { limit: 500 }).map(dailyCard) : [];
  const store = state.optional(MemberCardStoreKey);
  const older = store ? await store.listFor(state.profile(), accounts, MAX_EXPORTED) : [];
  return [...daily, ...older.map(olderCard).filter((c): c is IssuedCard => c !== null)];
}

/** Deletes every card of theirs (forgetting), daily and older; they then fail the check. */
export async function deleteCards(
  state: ApiState,
  accounts: readonly AccountRef[],
  person: PersonId | null,
): Promise<number> {
  const cards = state.optional(CardsKey);
  const daily = cards && person ? cards.deleteCards(person) : 0;
  const store = state.optional(MemberCardStoreKey);
  return daily + (store ? await store.deleteFor(state.profile(), accounts) : 0);
}

// ---- the public check -----------------------------------------------------------------------

/** What every answer of the check carries: a card can be deleted, so nobody may keep the answer. */
const CHECK_HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

/** The card behind a canonical serial, daily or older; `null` when there is none. */
async function bySerial(state: ApiState, serial: string): Promise<IssuedCard | null> {
  const daily = state.optional(CardsKey)?.card(serial);
  if (daily) return dailyCard(daily);
  const store = state.optional(MemberCardStoreKey);
  if (!store) return null;
  const found = await store.bySerial(state.profile(), serial);
  return found && isJsonObject(found.snapshot) ? olderCard(found) : null;
}

/**
 * The titles the holder of a daily card chose to show others (a title is theirs alone until they
 * make it public); none on an older member card, or when the cards cannot say.
 */
function shownTitles(state: ApiState, serial: string): string[] {
  const cards = state.optional(CardsKey);
  const daily = cards?.card(serial);
  if (!cards || !daily) return [];
  return cards.publicTitles(daily.person).map((t) => t.title);
}

/** `GET /api/public/card/{serial}`: the card, and its holder's public titles. */
async function checkCard(state: ApiState, c: ApiContext, input: string): Promise<PublicCard> {
  const wait = state.publicSide.admitCardCheck(state.publicSide.client(c));
  if (wait !== null) throw ApiError.tooMany(wait);
  const missing = () => new ApiError(404, NO_SUCH_CARD, CHECK_HEADERS);
  const serial = normalizeSerial(input);
  if (serial === null) throw missing();
  let card: IssuedCard | null;
  let titles: string[];
  try {
    card = await bySerial(state, serial);
    titles = card ? shownTitles(state, serial) : [];
  } catch (error) {
    log.warn({ error: errorMessage(error) }, "cannot check a card");
    throw new ApiError(503, "not available right now", CHECK_HEADERS);
  }
  if (!card) throw missing();
  return { ...card, titles };
}

/** `GET /api/public/card/{serial}`; served only while the public side is on (see `rpc.ts`). */
export const cardCheckRpc = {
  card: os.public.card.handler(async ({ input, context }) => {
    const card = await checkCard(context.state, context.c, input.params.serial);
    for (const [name, value] of Object.entries(CHECK_HEADERS)) context.resHeaders?.set(name, value);
    return card;
  }),
};

/**
 * The card behind a serial for a page that is open to anyone (the link preview): `null` for a
 * malformed, unknown, voided or unreadable one, so nothing of it leaves.
 */
export async function publicCard(state: ApiState, input: string): Promise<IssuedCard | null> {
  const serial = normalizeSerial(input);
  if (serial === null) return null;
  try {
    const card = await bySerial(state, serial);
    return card && card.voided_at === null ? card : null;
  } catch (error) {
    log.warn({ error: errorMessage(error) }, "cannot read a card for its preview");
    return null;
  }
}
