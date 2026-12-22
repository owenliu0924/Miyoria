// The picture cards on the API (`PictureCardsKey` of `@miyoria/play/cards`): a member's own page
// (the collection, drawing one, exchanging spare copies, a moment she offered them), the public odds, and the pool for the
// owner. The images are file routes. Which picture an image is of says nothing by itself: a member
// gets one they have, one they could exchange spare copies for now, or the featured one, and a 404
// for any other, whether it exists or not; the owner sees the pool's, never one she drew for one person.

import {
  type AdminPicture,
  type CardPicture,
  type DrawnPicture,
  FEATURED_PICTURE_PATH,
  MEMBER_PICTURES_PATH,
  type MemberPictures,
  PICTURES_PATH,
} from "@miyoria/contracts/api";
import { STRANGER } from "@miyoria/economy";
import {
  CardWalletKey,
  type DrawRefusal,
  type Picture,
  PictureCardsKey,
  type PictureCopy,
  type PictureService,
  type Stars,
} from "@miyoria/play/cards";
import { errorMessage, getLogger } from "@miyoria/runtime/kernel";
import { type AccountRef, accountRefString, type ContextKey } from "@miyoria/types";
import { os } from "./contract.js";
import { ApiError } from "./errors.js";
import { disposition } from "./files/serve.js";
import { loadMember, type MemberContext } from "./member.js";
import { param, type Route } from "./route.js";
import type { ApiContext, ApiState } from "./state.js";

const log = getLogger("api.card");

/** Copies the history goes back. */
const HISTORY = 200;

const NO_CARDS = "這個 Core 還不能抽卡";
const NO_PICTURE = "沒有這張圖";
const NO_MOMENT = "這張已經不在了";
const NO_DATE = "四星要填發生的日子才能核可";

const REFUSED: Readonly<Record<DrawRefusal["reason"], number>> = {
  paused: 409,
  closed: 409,
  daily_cap: 429,
  capped: 429,
  insufficient: 402,
  no_wallet: 503,
  refused: 403,
  gone: 404,
  expired: 409,
  refunded: 409,
};

function service(state: ApiState): PictureService {
  const pictures = state.optional(PictureCardsKey);
  if (!pictures) throw ApiError.unavailable(NO_CARDS);
  return pictures;
}

const pictureOf = (p: Picture): CardPicture => ({
  id: p.id,
  stars: p.stars,
  title: p.title,
  kind: p.kind,
  number: p.number,
  happened_at: p.happened_at,
  face_x: p.face_x,
  face_y: p.face_y,
});

const adminPicture = (p: Picture): AdminPicture => ({
  ...pictureOf(p),
  state: p.state,
  form: p.form,
  created_at: p.created_at,
});

const drawnOf = (copy: PictureCopy, charged: number, balance: number | null): DrawnPicture => ({
  serial: copy.serial,
  stars: copy.stars,
  picture: copy.picture === null ? null : pictureOf(copy.picture),
  charged,
  balance,
});

/** Their coins; `null` when their wallet cannot be used. */
export async function balanceOf(
  state: ApiState,
  who: MemberContext,
  account: AccountRef,
): Promise<number | null> {
  if (who.person === null) return null;
  try {
    const wallet = state.optional(CardWalletKey);
    return (await wallet?.balance({ person: who.person.id, account })) ?? null;
  } catch (error) {
    log.warn({ error: errorMessage(error) }, "cannot read a balance for the cards");
    return null;
  }
}

/**
 * Draws a picture card for `who`, paid from `account`: what the page and `/card` both do. A
 * refusal is thrown with its sentence.
 */
export async function drawPicture(
  state: ApiState,
  who: MemberContext,
  account: AccountRef,
  key: string,
  place: ContextKey | null,
): Promise<{ copy: PictureCopy; charged: number; balance: number | null }> {
  const pictures = service(state);
  if (who.person === null) throw new ApiError(403, STRANGER);
  const drawn = await pictures.draw({ person: who.person.id, account }, key, place);
  if (!drawn.ok) throw new ApiError(REFUSED[drawn.reason], drawn.message);
  if (drawn.charged > 0) await auditDraw(state, account, [drawn.copy]);
  return drawn;
}

async function auditDraw(state: ApiState, account: AccountRef, copies: PictureCopy[]) {
  const actor = accountRefString(account);
  for (const { serial, stars } of copies) {
    await state.auditAs(actor, "member.picture.draw", actor, { serial, stars }, true);
  }
}

/** The same for several at once: one charge, all of them or none. */
async function drawSeveral(
  state: ApiState,
  who: MemberContext,
  account: AccountRef,
  key: string,
): Promise<{ copies: PictureCopy[]; charged: number; balance: number | null }> {
  const pictures = service(state);
  if (who.person === null) throw new ApiError(403, STRANGER);
  const drawn = await pictures.drawSeveral({ person: who.person.id, account }, key);
  if (!drawn.ok) throw new ApiError(REFUSED[drawn.reason], drawn.message);
  if (drawn.charged > 0) await auditDraw(state, account, drawn.copies);
  return drawn;
}

/**
 * Buys the moment `id` she offered `who`, paid from `account`: what the page and the button in a
 * chat both do. A refusal is thrown with its sentence.
 */
export async function buyMoment(
  state: ApiState,
  who: MemberContext,
  account: AccountRef,
  id: string,
): Promise<{ copy: PictureCopy; charged: number; balance: number | null }> {
  const pictures = service(state);
  if (who.person === null) throw new ApiError(403, STRANGER);
  const bought = await pictures.buyMoment({ person: who.person.id, account }, id);
  if (!bought.ok) throw new ApiError(REFUSED[bought.reason], bought.message);
  if (bought.charged > 0) {
    const actor = accountRefString(account);
    const { serial } = bought.copy;
    await state.auditAs(actor, "member.picture.moment", id, { serial }, true);
  }
  return bought;
}

/** Their page. */
async function mine(state: ApiState, c: ApiContext, who: MemberContext): Promise<MemberPictures> {
  const pictures = service(state);
  const view = pictures.view(who.person?.id ?? null);
  return {
    open: view.open,
    paused: view.paused,
    price: view.price,
    per_day: view.per_day,
    left: view.left,
    to4: view.to4,
    to5: view.to5,
    balance: await balanceOf(state, who, c.get("member").account),
    pictures: view.pictures.map(({ picture, count, last_at }) => ({
      ...pictureOf(picture),
      count,
      last_at,
    })),
    drawing: view.drawing.map(({ copy, started_at, ahead, late }) => ({
      serial: copy.serial,
      stars: copy.stars,
      created_at: copy.created_at,
      started_at,
      ahead,
      late,
    })),
    ready: view.ready.flatMap(({ serial, picture }) =>
      picture === null ? [] : [{ serial, picture: pictureOf(picture) }],
    ),
    featured: view.featured === null ? null : pictureOf(view.featured),
    slots: view.slots.map(({ picture: { id, stars, kind, number }, owned }) => ({
      id,
      // The pool's have stars, all of them.
      stars: stars as Stars,
      kind,
      number,
      owned,
    })),
  };
}

export const picturesRpc = {
  mine: os.pictures.mine.handler(async ({ context }) => {
    const { state, c } = context;
    return mine(state, c, await loadMember(state, c));
  }),
  draw: os.pictures.draw.handler(async ({ input, context }) => {
    const { state, c } = context;
    const { account } = c.get("member");
    const who = await loadMember(state, c);
    const { key, count } = input.body;
    let copies: PictureCopy[];
    let paid: { charged: number; balance: number | null };
    if (count === 1) {
      const drawn = await drawPicture(state, who, account, key, null);
      [copies, paid] = [[drawn.copy], drawn];
    } else {
      const drawn = await drawSeveral(state, who, account, key);
      [copies, paid] = [drawn.copies, drawn];
    }
    const first = who.person === null ? new Set() : service(state).firsts(who.person.id, copies);
    return {
      cards: copies.map(({ serial, stars, picture }) => ({
        serial,
        stars,
        picture: picture === null ? null : pictureOf(picture),
        is_new: first.has(serial),
      })),
      charged: paid.charged,
      balance: paid.balance,
      mine: await mine(state, c, who),
    };
  }),
  history: os.pictures.history.handler(async ({ context }) => {
    const { state, c } = context;
    const pictures = service(state);
    const { person } = await loadMember(state, c);
    const copies = person === null ? [] : pictures.copies(person.id).slice(0, HISTORY);
    return {
      cards: copies.map(({ serial, stars, picture, created_at }) => ({
        serial,
        stars,
        title: picture?.title ?? null,
        got_at: created_at,
      })),
    };
  }),
  open: os.pictures.open.handler(async ({ input, context }) => {
    const { state, c } = context;
    const pictures = service(state);
    const who = await loadMember(state, c);
    if (who.person !== null) pictures.open(who.person.id, input.params.serial);
    return mine(state, c, who);
  }),
  exchange: os.pictures.exchange.handler(async ({ input, context }) => {
    const { state, c } = context;
    const pictures = service(state);
    const who = await loadMember(state, c);
    if (who.person === null) throw new ApiError(403, STRANGER);
    const { picture, want } = input.body;
    const done = await pictures.exchange(who.person.id, picture, want);
    if (!done.ok) throw ApiError.conflict(done.message);
    return drawnOf(done.copy, 0, null);
  }),
  moment: os.pictures.moment.handler(async ({ input, context }) => {
    const { state, c } = context;
    const pictures = service(state);
    const who = await loadMember(state, c);
    const moment = who.person === null ? null : pictures.moment(who.person.id, input.params.id);
    if (moment === null) throw ApiError.notFound(NO_MOMENT);
    const left = (Date.parse(moment.expires_at) - state.now()) / 1000;
    const picture = moment.copy?.picture ?? null;
    return {
      id: moment.id,
      state: moment.state,
      price: moment.price,
      seconds_left: moment.state === "offered" ? Math.max(Math.ceil(left), 0) : 0,
      serial: moment.copy?.serial ?? null,
      picture: picture === null ? null : pictureOf(picture),
    };
  }),
  buyMoment: os.pictures.buyMoment.handler(async ({ input, context }) => {
    const { state, c } = context;
    const { account } = c.get("member");
    const who = await loadMember(state, c);
    const { copy, charged, balance } = await buyMoment(state, who, account, input.params.id);
    return drawnOf(copy, charged, balance);
  }),
  odds: os.pictures.odds.handler(({ context }) => service(context.state).odds()),
};

export const picturesAdminRpc = {
  list: os.picturesAdmin.list.handler(({ input, context }) => ({
    pictures: service(context.state).list(input.query?.state).map(adminPicture),
  })),
  update: os.picturesAdmin.update.handler(async ({ input, context }) => {
    const { state, c } = context;
    const { id } = input.params;
    const { happened_at, ...rest } = input.body;
    const updated = service(state).update(id, {
      ...rest,
      ...(happened_at === undefined ? {} : { happened_at }),
    });
    if (updated === null) throw ApiError.notFound(NO_PICTURE);
    if (updated === "no_date") throw ApiError.badRequest(NO_DATE);
    await state.audit(c, "cards.picture.update", id, { fields: Object.keys(input.body) }, true);
    return adminPicture(updated);
  }),
  import: os.picturesAdmin.import.handler(async ({ context }) => {
    const { state, c } = context;
    const { imported, problems } = await service(state).import();
    const count = { imported: imported.length, problems: problems.length };
    await state.audit(c, "cards.picture.import", "inbox", count, true);
    return { imported: imported.map(adminPicture), problems };
  }),
};

// ---- the images ---------------------------------------------------------------------------------

/** The file of `picture`. One picture's file never changes, so the browser may keep it a day. */
export async function imageOf(
  pictures: PictureService,
  picture: Picture | null,
  download: boolean,
): Promise<Response> {
  const image = picture === null ? null : await pictures.image(picture);
  if (picture === null || image === null) throw ApiError.notFound(NO_PICTURE);
  const no = String(picture.number).padStart(2, "0");
  const ext = image.type.slice("image/".length).replace("jpeg", "jpg");
  const what = picture.stars === 0 ? "moment" : `${picture.stars}star`;
  const name = `miyoria-${what}-no${no}.${ext}`;
  return new Response(image.bytes as unknown as ArrayBuffer, {
    status: 200,
    headers: {
      "content-type": image.type,
      "content-length": String(image.bytes.byteLength),
      "content-disposition": disposition(download ? "attachment" : "inline", name),
      "cache-control": "private, max-age=86400",
      "x-content-type-options": "nosniff",
    },
  });
}

const wantsFile = (c: ApiContext): boolean => c.req.query("download") === "1";

async function memberImage(state: ApiState, c: ApiContext): Promise<Response> {
  const pictures = service(state);
  const person = (await loadMember(state, c)).person?.id ?? null;
  const id = param(c, "id");
  if (person === null || !pictures.maySee(person, id)) throw ApiError.notFound(NO_PICTURE);
  return imageOf(pictures, pictures.picture(id), wantsFile(c));
}

/** The one picture a member may look at before they have it. */
async function featuredImage(state: ApiState, c: ApiContext): Promise<Response> {
  const pictures = service(state);
  const picture = pictures.featured();
  if (picture?.id !== c.req.query("of")) throw ApiError.notFound(NO_PICTURE);
  return imageOf(pictures, picture, false);
}

async function adminImage(state: ApiState, c: ApiContext): Promise<Response> {
  const pictures = service(state);
  const picture = pictures.picture(param(c, "id"));
  return imageOf(pictures, picture?.person === null ? picture : null, wantsFile(c));
}

/**
 * The image routes, not on the route table: a member's (none while the public side is off) and the
 * owner's. A page of the collection asks for many at once, so they are not counted against the
 * member's limit.
 */
export function pictureRoutes(state: ApiState): Route[] {
  const admin: Route = {
    method: "GET",
    path: `${PICTURES_PATH}/:id/image`,
    handler: (c) => adminImage(state, c),
  };
  if (!state.publicSide.config.enabled) return [admin];
  return [
    admin,
    // Before the picture of any id, whose path would take its place.
    {
      method: "GET",
      path: FEATURED_PICTURE_PATH,
      handler: (c) => featuredImage(state, c),
      member: true,
    },
    {
      method: "GET",
      path: `${MEMBER_PICTURES_PATH}/:id/image`,
      handler: (c) => memberImage(state, c),
      member: true,
    },
  ];
}
