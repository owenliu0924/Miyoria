// Her cards. The picture cards: drawing one for fish coins, the collection, exchanging spare copies,
// the public odds, and the pictures the owner looks at before anyone can draw them. And the older
// relationship cards (docs/archive/design/v5-play.md §2, §6.3), not sold any more: a person's own cards,
// one card with what only its owner sees, and the dex (the parts they collected, series and titles,
// and the old collectibles as the closed series 舊收藏). The admin side reads one person's cards and
// dex. Nothing here ranks anybody against anybody.

import { z } from "zod";
import { CardPartSchema, IssuedCardSchema } from "./member.js";
import { route } from "./route.js";

// ---- the picture cards -------------------------------------------------------------------------

/** The image of a picture somebody may see: `GET {path}/{id}/image`, `?download=1` for a file. */
export const MEMBER_PICTURES_PATH = "/api/member/pictures";
/** The image of the picture the page shows of what can be drawn (`featured`), theirs or not:
 * `?of=<its id>`, and `404` once another one has taken its place. */
export const FEATURED_PICTURE_PATH = `${MEMBER_PICTURES_PATH}/featured/image`;
/** The same for the owner, of the pool's pictures: `GET {path}/{id}/image`. */
export const PICTURES_PATH = "/api/pictures";

const Stars = z.union([z.literal(3), z.literal(4), z.literal(5)]);
/** 0: a moment of a chat she drew for them, which has no stars. */
const StarsOrNone = z.union([z.literal(0), Stars]);
const PictureKind = z.enum(["daily", "trip", "moment", "own"]);
const PictureStateEnum = z.enum(["review", "approved", "retired"]);
const Unit = z.number().min(0).max(1);
const Day = z.iso.date();

/** A picture of her, without a frame; its image is a route of its own. */
export const CardPictureSchema = z
  .object({
    id: z.string(),
    /** 3: her days and trips; 4: something that happened in the group; 5: drawn for one person; 0: a
     * moment of a chat, drawn for one person. */
    stars: StarsOrNone,
    title: z.string(),
    kind: PictureKind,
    /** Its number among the pictures of its stars (for a five-star one, among all of those). */
    number: z.number().int(),
    /** The day it happened, `YYYY-MM-DD`. */
    happened_at: z.string().nullable(),
    /** The centre of her face, 0..1 of the width and the height. */
    face_x: z.number(),
    face_y: z.number(),
  })
  .meta({ id: "ApiCardPicture" });
export type CardPicture = z.output<typeof CardPictureSchema>;

/** A picture they have. */
export const OwnedPictureSchema = CardPictureSchema.extend({
  /** Copies of it they have. */
  count: z.number().int(),
  /** When they got the newest one. */
  last_at: z.string(),
}).meta({ id: "ApiOwnedPicture" });
export type OwnedPicture = z.output<typeof OwnedPictureSchema>;

/** `GET /api/member/pictures`: theirs alone. */
export const MemberPicturesSchema = z
  .object({
    /** Whether anything can be drawn now. */
    open: z.boolean(),
    /** Drawing is switched off for a while: no draws and no moments, and what is in `drawing` waits.
     * Everything else works. */
    paused: z.boolean(),
    /** Fish coins per draw. */
    price: z.number().int(),
    /** null: no limit. */
    per_day: z.number().int().nullable(),
    /** Draws left today; null: no limit. */
    left: z.number().int().nullable(),
    /** The draw by which four stars or more are certain, counted from the next one (1: the next);
     * null: there are no four-star pictures yet. */
    to4: z.number().int().nullable(),
    /** The same for five stars. */
    to5: z.number().int(),
    /** Their coins now; null when their wallet cannot be used. */
    balance: z.number().nullable(),
    /** Newest first. */
    pictures: z.array(OwnedPictureSchema),
    /** What she is still drawing for them (five stars, or a moment: 0), newest first. */
    drawing: z.array(
      z.object({
        serial: z.string(),
        stars: StarsOrNone,
        /** When they drew it. */
        created_at: z.string(),
        /** When she began this one; null: not yet, or not known. */
        started_at: z.string().nullable(),
        /** Pictures, anybody's, she draws before it. */
        ahead: z.number().int(),
        /** A try failed or drawing fails now: nobody can say when it is done. */
        late: z.boolean(),
      }),
    ),
    /** Five-star ones she has finished and they have not looked at yet, oldest first; they are among
     * `pictures` too. */
    ready: z.array(z.object({ serial: z.string(), picture: CardPictureSchema })),
    /** The newest picture that can be drawn, theirs or not; its image is at `FEATURED_PICTURE_PATH`. */
    featured: CardPictureSchema.nullable(),
    /** Every picture that can be drawn, by stars and number: no more than that it exists. */
    slots: z.array(
      z.object({
        id: z.string(),
        stars: Stars,
        kind: PictureKind,
        number: z.number().int(),
        owned: z.boolean(),
      }),
    ),
  })
  .meta({ id: "ApiMemberPictures" });
export type MemberPictures = z.output<typeof MemberPicturesSchema>;

/** Body of `POST /api/member/pictures/draws`: the same `key` is the same draw, paid once. */
export const DrawPictureRequestSchema = z
  .strictObject({
    key: z.string().regex(/^[\w:.-]{8,128}$/),
    /** Ten are one draw at ten times the price: all of them, or none. */
    count: z.union([z.literal(1), z.literal(10)]).default(1),
  })
  .meta({ id: "ApiDrawPictureRequest" });
export type DrawPictureRequest = z.input<typeof DrawPictureRequestSchema>;

/** A card they just got for spare copies or for a moment. */
export const DrawnPictureSchema = z
  .object({
    serial: z.string(),
    stars: StarsOrNone,
    /** Null: five stars or a moment, and she is drawing it now. */
    picture: CardPictureSchema.nullable(),
    /** Coins this request took (0 for a retry with the same key, and for an exchange). */
    charged: z.number().int(),
    /** What is left, when it is known. */
    balance: z.number().nullable(),
  })
  .meta({ id: "ApiDrawnPicture" });
export type DrawnPicture = z.output<typeof DrawnPictureSchema>;

/** What a draw gave: its cards in the order they came. */
export const DrawnPicturesSchema = z
  .object({
    cards: z.array(
      z.object({
        serial: z.string(),
        stars: StarsOrNone,
        /** Null: five stars, and she is drawing it now. */
        picture: CardPictureSchema.nullable(),
        /** They did not have this picture before. */
        is_new: z.boolean(),
      }),
    ),
    /** Coins this request took (0 for a retry with the same key). */
    charged: z.number().int(),
    /** What is left, when it is known. */
    balance: z.number().nullable(),
    /** Their page after the draw, so that nothing has to be asked again. */
    mine: MemberPicturesSchema,
  })
  .meta({ id: "ApiDrawnPictures" });
export type DrawnPictures = z.output<typeof DrawnPicturesSchema>;

/** `GET /api/member/pictures/history`: the copies they have, newest first, the last 200. */
export const PictureHistorySchema = z
  .object({
    cards: z.array(
      z.object({
        serial: z.string(),
        stars: StarsOrNone,
        /** Null while she is still drawing it. */
        title: z.string().nullable(),
        got_at: z.string(),
      }),
    ),
  })
  .meta({ id: "ApiPictureHistory" });
export type PictureHistory = z.output<typeof PictureHistorySchema>;

/** `GET /api/member/pictures/moments/{id}`: a moment she offered to draw for them. */
export const PictureMomentSchema = z
  .object({
    id: z.string(),
    /** `refunded`: it could not be drawn and the coins went back. */
    state: z.enum(["offered", "bought", "expired", "refunded"]),
    /** Fish coins it costs. */
    price: z.number().int(),
    /** Seconds the offer still stands; 0 once it does not. */
    seconds_left: z.number().int(),
    /** Their copy once it is bought. */
    serial: z.string().nullable(),
    /** Null until it is drawn. */
    picture: CardPictureSchema.nullable(),
  })
  .meta({ id: "ApiPictureMoment" });
export type PictureMoment = z.output<typeof PictureMomentSchema>;

/** Body of `POST /api/member/pictures/exchange`: three spare copies of `picture` for one `want`. */
export const ExchangePictureRequestSchema = z
  .strictObject({ picture: z.string().max(64), want: z.string().max(64) })
  .meta({ id: "ApiExchangePictureRequest" });
export type ExchangePictureRequest = z.input<typeof ExchangePictureRequestSchema>;

const StarOdds = z.array(
  z.object({
    stars: Stars,
    /** Exact, 0..100. */
    percent: z.number(),
    /** Two decimals; the list sums to 100.00. */
    shown: z.string(),
  }),
);

/** `GET /api/public/pictures/odds`: what every draw is drawn by now, the same for everyone. */
export const PictureOddsSchema = z
  .object({
    open: z.boolean(),
    price: z.number().int(),
    /** Draws a day; null: no limit. */
    per_day: z.number().int().nullable(),
    /** One draw without a guarantee. */
    stars: StarOdds,
    /** Within `within` draws one is drawn by `stars`; null: there are no four-star pictures yet. */
    guarantee4: z.object({ within: z.number().int(), stars: StarOdds }).nullable(),
    /** Within `within` draws one has five stars. */
    guarantee5: z.object({ within: z.number().int() }),
  })
  .meta({ id: "ApiPictureOdds" });
export type PictureOdds = z.output<typeof PictureOddsSchema>;

/** A picture of the pool, for the owner. */
export const AdminPictureSchema = CardPictureSchema.extend({
  /** Only an approved one can be drawn. */
  state: PictureStateEnum,
  /** What it was drawn from, as it came. */
  form: z.unknown(),
  created_at: z.string(),
}).meta({ id: "ApiAdminPicture" });
export type AdminPicture = z.output<typeof AdminPictureSchema>;

export const AdminPicturesSchema = z
  .object({ pictures: z.array(AdminPictureSchema) })
  .meta({ id: "ApiAdminPictures" });
export type AdminPictures = z.output<typeof AdminPicturesSchema>;

/** Body of `PATCH /api/pictures/{id}`: what is absent stays. */
export const UpdatePictureRequestSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(40).optional(),
    /** A picture of other stars gets the next number there. */
    stars: z.union([z.literal(3), z.literal(4)]).optional(),
    state: PictureStateEnum.optional(),
    face_x: Unit.optional(),
    face_y: Unit.optional(),
    /** An approved four-star picture needs one. */
    happened_at: Day.nullable().optional(),
  })
  .meta({ id: "ApiUpdatePictureRequest" });
export type UpdatePictureRequest = z.input<typeof UpdatePictureRequestSchema>;

/** `POST /api/pictures/import`: what came in from the inbox, and what stays there and why. */
export const ImportedPicturesSchema = z
  .object({
    imported: z.array(AdminPictureSchema),
    problems: z.array(z.object({ file: z.string(), problem: z.string() })),
  })
  .meta({ id: "ApiImportedPictures" });
export type ImportedPictures = z.output<typeof ImportedPicturesSchema>;

// ---- the relationship cards --------------------------------------------------------------------

/**
 * One of their cards in their list, with what only its owner sees: what one card's page needs,
 * so the list asks for nothing more per card. An older member card cost nothing it knows of, had
 * no pity or wishes, and keeps its fixed portrait.
 */
export const ListedCardSchema = IssuedCardSchema.extend({
  /** Fish coins it cost. */
  price: z.number().int(),
  /** The pity decided its rarity. */
  pity_hit: z.boolean(),
  /** Wished parts it has (their ids). */
  wished: z.array(z.string()),
  /**
   * Its picture: `live`, her picture rendered from what the card drew (opaque, its background
   * drawn; the fixed portrait stands in while it cannot be rendered), or `fixed`, the cut-out
   * portrait of its `pose`.
   */
  portrait: z.enum(["live", "fixed"]),
}).meta({ id: "ApiListedCard" });
export type ListedCard = z.output<typeof ListedCardSchema>;

/** `GET /api/member/cards`: their cards, newest first, daily and older ones together. */
export const MyCardsSchema = z
  .object({ cards: z.array(ListedCardSchema) })
  .meta({ id: "ApiMyCards" });
export type MyCards = z.output<typeof MyCardsSchema>;

/** One of their cards, with what only its owner sees. */
export const MyCardSchema = z
  .object({
    card: IssuedCardSchema,
    /** The pity decided its rarity. */
    pity_hit: z.boolean(),
    /** Wished parts it has (their ids). */
    wished: z.array(z.string()),
    /** Fish coins it cost. */
    price: z.number().int(),
  })
  .meta({ id: "ApiMyCard" });
export type MyCard = z.output<typeof MyCardSchema>;

/** One part they have. */
export const DexPartSchema = CardPartSchema.extend({
  series: z.string().nullable(),
  /** How many of their cards had it. */
  count: z.number().int(),
  first_at: z.string(),
}).meta({ id: "ApiDexPart" });
export type DexPart = z.output<typeof DexPartSchema>;

export const DexSeriesSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    title: z.string(),
    owned: z.number().int(),
    total: z.number().int(),
    complete: z.boolean(),
  })
  .meta({ id: "ApiDexSeries" });
export type DexSeries = z.output<typeof DexSeriesSchema>;

export const CardTitleSchema = z
  .object({
    series: z.string(),
    title: z.string(),
    /** Shown to others; private by default. */
    public: z.boolean(),
    earned_at: z.string(),
  })
  .meta({ id: "ApiCardTitle" });
export type CardTitle = z.output<typeof CardTitleSchema>;

/** Body of `PUT /api/member/cards/titles/{series}`: shown to others, or theirs alone. */
export const SetCardTitleRequestSchema = z
  .strictObject({ public: z.boolean() })
  .meta({ id: "ApiSetCardTitleRequest" });
export type SetCardTitleRequest = z.input<typeof SetCardTitleRequestSchema>;

/** An old collectible, kept as it was (copies counted together). */
export const LegacyItemSchema = z
  .object({
    item: z.string(),
    name: z.string(),
    rarity: z.string(),
    /** The old series' name. */
    series: z.string().nullable(),
    count: z.number().int(),
    first_at: z.string(),
  })
  .meta({ id: "ApiLegacyItem" });
export type LegacyItem = z.output<typeof LegacyItemSchema>;

/** `GET /api/member/cards/dex`: theirs alone. */
export const CardDexSchema = z
  .object({
    parts: z.array(DexPartSchema),
    series: z.array(DexSeriesSchema),
    titles: z.array(CardTitleSchema),
    /** The closed series 舊收藏: what the old collection gave them; nothing can be added to it. */
    legacy: z.object({ name: z.string(), items: z.array(LegacyItemSchema) }),
  })
  .meta({ id: "ApiCardDex" });
export type CardDex = z.output<typeof CardDexSchema>;

/** One part of the catalogue. */
export const CataloguePartSchema = CardPartSchema.extend({
  /** The series it counts toward, and that series' name; null: none. */
  series: z.string().nullable(),
  series_name: z.string().nullable(),
  /** Only a card dropped in a channel can give it. */
  drop_only: z.boolean(),
  /** "Nothing there" (an empty hand, no accessory): drawn and shown, never collected. */
  blank: z.boolean(),
  /** A disabled part is never drawn and does not count toward its series. */
  enabled: z.boolean(),
}).meta({ id: "ApiCataloguePart" });
export type CataloguePart = z.output<typeof CataloguePartSchema>;

/** `GET /api/member/cards/catalogue`: every part, by slot then id, and every series. */
export const CardCatalogueSchema = z
  .object({
    parts: z.array(CataloguePartSchema),
    series: z.array(z.object({ id: z.string(), name: z.string(), title: z.string() })),
  })
  .meta({ id: "ApiCardCatalogue" });
export type CardCatalogue = z.output<typeof CardCatalogueSchema>;

/** `GET /api/people/{id}/cards`: one person's cards for the owner. */
export const PersonCardsSchema = z
  .object({
    cards: z.array(MyCardSchema),
    dex: CardDexSchema,
  })
  .meta({ id: "ApiPersonCards" });
export type PersonCards = z.output<typeof PersonCardsSchema>;

/**
 * The picture cards. The member routes need a session (by cookie) and are limited per account; the
 * odds are open to anyone. A picture's image is a file route, not on this table.
 */
export const pictures = {
  mine: route
    .meta({ audience: "member", permission: null, limited: true })
    .route({ method: "GET", path: MEMBER_PICTURES_PATH })
    .output(MemberPicturesSchema),
  /** `402` too few coins, `409` nothing can be drawn now, `429` the day is used up. */
  draw: route
    .meta({ audience: "member", permission: null, limited: true })
    .route({ method: "POST", path: `${MEMBER_PICTURES_PATH}/draws` })
    .input(z.object({ body: DrawPictureRequestSchema }))
    .output(DrawnPicturesSchema),
  history: route
    .meta({ audience: "member", permission: null, limited: true })
    .route({ method: "GET", path: `${MEMBER_PICTURES_PATH}/history` })
    .output(PictureHistorySchema),
  /** They looked at a five-star picture she finished; again, or for one not theirs, nothing happens. */
  open: route
    .meta({ audience: "member", permission: null, limited: true })
    .route({ method: "POST", path: `${MEMBER_PICTURES_PATH}/copies/{serial}/open` })
    .input(z.object({ params: z.object({ serial: z.string() }) }))
    .output(MemberPicturesSchema),
  /** `409` with a sentence when it cannot be exchanged: one copy of `picture` always stays. */
  exchange: route
    .meta({ audience: "member", permission: null, limited: true })
    .route({ method: "POST", path: `${MEMBER_PICTURES_PATH}/exchange` })
    .input(z.object({ body: ExchangePictureRequestSchema }))
    .output(DrawnPictureSchema),
  /** Theirs only; `404` for any other. */
  moment: route
    .meta({ audience: "member", permission: null, limited: true })
    .route({ method: "GET", path: `${MEMBER_PICTURES_PATH}/moments/{id}` })
    .input(z.object({ params: z.object({ id: z.string() }) }))
    .output(PictureMomentSchema),
  /** Paid once: again, it is the same copy. `402` too few coins, `409` it is over or given back. */
  buyMoment: route
    .meta({ audience: "member", permission: null, limited: true })
    .route({ method: "POST", path: `${MEMBER_PICTURES_PATH}/moments/{id}/buy` })
    .input(z.object({ params: z.object({ id: z.string() }) }))
    .output(DrawnPictureSchema),
  odds: route
    .meta({ audience: "public", permission: null })
    .route({ method: "GET", path: "/api/public/pictures/odds" })
    .output(PictureOddsSchema),
};

/** The owner's side of the pictures: those of the pool, never the ones drawn for one person. */
export const picturesAdmin = {
  list: route
    .meta({ audience: "admin", permission: null })
    .route({ method: "GET", path: PICTURES_PATH })
    .input(z.object({ query: z.object({ state: PictureStateEnum.optional() }).optional() }))
    .output(AdminPicturesSchema),
  // Before the picture of any id, whose path would take its place.
  import: route
    .meta({ audience: "admin", permission: null })
    .route({ method: "POST", path: `${PICTURES_PATH}/import` })
    .output(ImportedPicturesSchema),
  /** `400` for an approved four-star picture without its day. */
  update: route
    .meta({ audience: "admin", permission: null })
    .route({ method: "PATCH", path: `${PICTURES_PATH}/{id}` })
    .input(z.object({ params: z.object({ id: z.string() }), body: UpdatePictureRequestSchema }))
    .output(AdminPictureSchema),
};

/** The relationship cards: member routes, by session and limited per account. */
export const cards = {
  mine: route
    .meta({ audience: "member", permission: null, limited: true })
    .route({ method: "GET", path: "/api/member/cards" })
    .output(MyCardsSchema),
  /** One of their own cards; `404` for a card that is not theirs. */
  one: route
    .meta({ audience: "member", permission: null, limited: true })
    .route({ method: "GET", path: "/api/member/card/{serial}" })
    .input(z.object({ params: z.object({ serial: z.string() }) }))
    .output(MyCardSchema),
  dex: route
    .meta({ audience: "member", permission: null, limited: true })
    .route({ method: "GET", path: "/api/member/cards/dex" })
    .output(CardDexSchema),
  /**
   * One of their titles shown to others (on the public check of their cards) or theirs alone;
   * `404` for a title they do not have.
   */
  setTitle: route
    .meta({ audience: "member", permission: null, limited: true })
    .route({ method: "PUT", path: "/api/member/cards/titles/{series}" })
    .input(z.object({ params: z.object({ series: z.string() }), body: SetCardTitleRequestSchema }))
    .output(CardTitleSchema),
  /** The whole catalogue, owned or not: what the dex shows gaps from. */
  catalogue: route
    .meta({ audience: "member", permission: null, limited: true })
    .route({ method: "GET", path: "/api/member/cards/catalogue" })
    .output(CardCatalogueSchema),
};

/** The owner's side: one person's cards and dex. */
export const cardsAdmin = {
  person: route
    .meta({ audience: "admin", permission: null })
    .route({ method: "GET", path: "/api/people/{id}/cards" })
    .input(z.object({ params: z.object({ id: z.string() }) }))
    .output(PersonCardsSchema),
};
