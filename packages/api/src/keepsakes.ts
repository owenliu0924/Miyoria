// `KeepsakesKey`: cards and fortune slips for a command in Discord (docs/archive/design/v4-plan.md §9.3).
//
// The same functions the member routes call, with the same checks (a stranger or a blocked person
// is answered as before, the day limit, the price, the refund), only the caller is an account and
// a name instead of a web session. A refusal is turned into words here so the command never sees
// an exception.

import type { IssuedCard } from "@miyoria/contracts/api";
import { CardsKey, PictureCardsKey, type PictureCopy, type Stars } from "@miyoria/play/cards";
import { errorMessage, getLogger } from "@miyoria/runtime/kernel";
import {
  type AccountRef,
  accountRefString,
  type ContextKey,
  type KeepsakeCard,
  type KeepsakeCardBook,
  type KeepsakeCardImage,
  type KeepsakeFortune,
  type KeepsakeOdds,
  type KeepsakePicture,
  type KeepsakePictures,
  type KeepsakeResult,
  type Keepsakes,
  type KeepsakeWho,
  sameAccount,
} from "@miyoria/types";
import { publicCard } from "./card.js";
import { keepsakeFor } from "./card-faces.js";
import { ApiError } from "./errors.js";
import { drawFortune, fortuneTodayOf } from "./fortune-routes.js";
import { loadMemberOf, type MemberContext } from "./member.js";
import { cardPng } from "./og.js";
import { drawPicture } from "./picture-routes.js";
import type { ApiState } from "./state.js";

const log = getLogger("api.keepsakes");

const BUSY = "太頻繁了,請稍後再試";
const FAILED = "現在沒辦法,請稍後再試";

function refused(error: unknown): { ok: false; status: number; message: string } {
  if (error instanceof ApiError) return { ok: false, status: error.status, message: error.message };
  log.warn({ error: errorMessage(error) }, "a keepsake failed");
  return { ok: false, status: 503, message: FAILED };
}

export class KeepsakeService implements Keepsakes {
  constructor(private readonly state: ApiState) {}

  async fortuneToday(
    account: AccountRef,
  ): Promise<{ fortune: KeepsakeFortune | null; price: number }> {
    return fortuneTodayOf(this.state, account);
  }

  async drawFortune(who: KeepsakeWho, key: string): Promise<KeepsakeResult<KeepsakeFortune>> {
    // Each draw asks a model: the same hourly allowance as on the page.
    const wait = this.state.publicSide.admitHeavy(`fortune:${accountRefString(who.account)}`);
    if (wait !== null) return { ok: false, status: 429, message: BUSY };
    try {
      const drawn = await drawFortune(this.state, who, key);
      return { ok: true, value: drawn.fortune, charged: drawn.charged, balance: drawn.balance };
    } catch (error) {
      return refused(error);
    }
  }

  async pictures(account: AccountRef): Promise<KeepsakePictures> {
    const pictures = this.state.optional(PictureCardsKey);
    if (!pictures) return { open: false, price: 0, per_day: 0, left: 0, latest: null };
    const who = await loadMemberOf(this.state, account);
    const given = await keepsakeFor(this.state, who, nameOf(who, account), null);
    const person = who.person?.id ?? null;
    const { open, price, per_day, left } = pictures.view(person);
    const newest = person === null ? undefined : pictures.copies(person).find(isCard);
    return {
      open,
      price,
      per_day,
      left,
      latest: newest === undefined ? null : keepsakePicture(newest),
      ...(given === null ? {} : { keepsake: keepsakeCard(given) }),
    };
  }

  async drawPicture(
    who: KeepsakeWho,
    key: string,
    place: ContextKey | null,
  ): Promise<KeepsakeResult<KeepsakePicture>> {
    try {
      const member = await loadMemberOf(this.state, who.account);
      const drawn = await drawPicture(this.state, member, who.account, key, place);
      const { copy, charged, balance } = drawn;
      return { ok: true, value: keepsakePicture(copy as CardCopy), charged, balance };
    } catch (error) {
      return refused(error);
    }
  }

  async pictureImage(account: AccountRef, serial: string): Promise<KeepsakeCardImage | null> {
    try {
      const pictures = this.state.optional(PictureCardsKey);
      const person = (await loadMemberOf(this.state, account)).person?.id ?? null;
      if (!pictures || person === null) return null;
      const picture = pictures.copies(person).find((c) => c.serial === serial)?.picture ?? null;
      const image = picture === null ? null : await pictures.image(picture);
      if (image === null) return null;
      const ext = image.type.slice("image/".length);
      return { name: `miyoria-${serial}.${ext}`, data: image.bytes, contentType: image.type };
    } catch (error) {
      log.warn({ error: errorMessage(error) }, "cannot read a picture for a chat reply");
      return null;
    }
  }

  async cardImage(serial: string): Promise<KeepsakeCardImage | null> {
    try {
      const card = await publicCard(this.state, serial);
      if (card === null) return null;
      const data = await cardPng(this.state, card);
      return { name: `miyoria-card-${card.serial}.png`, data, contentType: "image/png" };
    } catch (error) {
      log.warn({ error: errorMessage(error) }, "cannot draw a card for a chat reply");
      return null;
    }
  }

  async cardBook(account: AccountRef): Promise<KeepsakeResult<KeepsakeCardBook>> {
    const cards = this.state.optional(CardsKey);
    if (!cards) return { ok: false, status: 503, message: FAILED };
    try {
      const member = await loadMemberOf(this.state, account);
      await keepsakeFor(this.state, member, nameOf(member, account), null);
      const person = member.person?.id ?? null;
      if (person === null) {
        return {
          ok: true,
          value: {
            series: [],
            parts: { owned: 0, total: 0 },
            titles: [],
            legacy: [],
          },
          charged: 0,
          balance: null,
        };
      }
      const dex = cards.dex(person);
      const catalogue = cards.catalogue();
      const collectable = catalogue.filter((p) => p.enabled && !p.blank && !p.drop_only);
      return {
        ok: true,
        value: {
          series: dex.series.map((s) => ({
            name: s.name,
            owned: s.owned,
            total: s.total,
            title: s.title,
            complete: s.complete,
          })),
          parts: { owned: dex.parts.length, total: collectable.length },
          titles: dex.titles.map((t) => t.title),
          legacy: dex.legacy.items.map((i) => ({ name: i.name, count: i.count })),
        },
        charged: 0,
        balance: null,
      };
    } catch (error) {
      return refused(error);
    }
  }

  async cardOdds(): Promise<KeepsakeOdds | null> {
    const odds = this.state.optional(PictureCardsKey)?.odds();
    if (!odds) return null;
    return {
      price: odds.price,
      per_day: odds.per_day,
      stars: odds.stars.map((s) => ({ stars: s.stars, shown: s.shown })),
      guarantee4: odds.guarantee4?.within ?? null,
      guarantee5: odds.guarantee5.within,
    };
  }
}

/** The name `account` was last seen with, for a card given with no command name to hand. */
function nameOf(who: MemberContext, account: AccountRef): string {
  const seen = who.person?.accounts.find((a) => sameAccount(a.account, account));
  return seen?.display_name ?? who.person?.display_name ?? "";
}

/** A copy with stars: a card, not a moment of a chat. */
type CardCopy = PictureCopy & { stars: Stars };
const isCard = (copy: PictureCopy): copy is CardCopy => copy.stars !== 0;

/** A picture card as a chat reply shows it. */
function keepsakePicture({ serial, stars, picture }: CardCopy): KeepsakePicture {
  if (picture === null) return { serial, stars, picture: null };
  const { title, number, happened_at } = picture;
  return { serial, stars, picture: { title, number, happened_at } };
}

/** A relationship card as a chat reply shows it. */
function keepsakeCard(card: IssuedCard): KeepsakeCard {
  return {
    serial: card.serial,
    number: card.number,
    issued_at: card.issued_at,
    relationship: card.relationship,
    line: card.line,
    stamp: card.stamp,
    fields: card.fields,
    foil: card.foil,
    rarity: card.rarity,
    parts: card.parts.map((p) => p.name),
    expression: card.expression,
    ...(card.kind === undefined ? {} : { kind: card.kind }),
  };
}
