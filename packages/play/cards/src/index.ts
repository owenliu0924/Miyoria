// @miyoria/play/cards: pictures of her as cards people draw for fish coins, and the relationship
// cards she gives (docs/archive/design/v5-play.md §2, §6; cards.md).
//
// Picture cards:
// - `pictures.ts`: `PictureService` (`PictureCardsKey`): the draw, the collection, exchanging spare
//   copies, the pool the owner approves, the odds, and having a five-star picture drawn.
// - `moments.ts`: the moments of a chat she offers to draw. `own-drawings.ts`: the pictures of her own
//   day she draws for the pool. `paint.ts`: drawing one from its form.
// - `picture-draw.ts`: the stars, the guarantees and the odds as pure functions.
// - `picture-store.ts`, `picture-files.ts`: the pictures, copies and luck in the database, and the
//   pictures' folder with its inbox.
// - `picture-prompt.ts`, `draw-client.ts`, `picture-artist.ts`: the form a picture is drawn from,
//   the drawing service, and the port she thinks of a picture through
//   (`PictureArtistKey`, the api's to provide).
// - `wallet.ts`: the port through which a draw is paid (`CardWalletKey`, the economy's to provide).
//
// Relationship cards:
// - `service.ts`: `CardService` (`CardsKey`): milestone cards and keepsakes, and every older card.
// - `catalogue.ts`: the slots, rarities, series and the catalogue `cards_parts` is seeded with.
// - `draw.ts`: the draw of a card's parts as pure functions with the random source passed in.
// - `expressions.ts`: which expressions each tier of the relationship may show.
// - `dex.ts`: series progress and titles. `legacy.ts`: the old collectibles, the closed series 舊收藏.
// - `faces.ts`: the port her words on a card come through (`CardFacesKey`, the api's to provide).
// - `portrait.ts`: the seam for her rendered picture (`CardPortraitKey`), and the fixed portrait
//   nearest each expression.
//
// `config.ts`: `[modules.cards]`. `schema.ts`, `migrations.ts`, `store.ts`: the `cards` store plugin.
// `events.ts`: what is written to the event log. `notes.ts`: what she hears of a card. `module.ts`:
// module `cards`.

export {
  drawPool,
  isRare,
  isRarity,
  isSlot,
  type Part,
  RARITIES,
  type Rarity,
  rarityRank,
  SEED_PARTS,
  SERIES,
  type Series,
  SLOT_NAMES,
  SLOTS,
  type Slot,
  seriesOf,
} from "./catalogue.js";
export {
  type CardsConfig,
  CardsConfigSchema,
  cardsConfig,
  drawRules,
  starRules,
} from "./config.js";
export { completedBy, type SeriesProgress, seriesParts, seriesProgress } from "./dex.js";
export {
  CardsError,
  type DrawInput,
  type DrawnCard,
  type DrawnPart,
  type DrawRules,
  type DrawSnapshot,
  drawCard,
  drawnPart,
  headlineSlots,
  type Random,
  type RarityWeights,
  rarityChances,
  seededRandom,
  slotParts,
} from "./draw.js";
export { DrawClient, DrawError, type DrawJob } from "./draw-client.js";
export {
  CARDS_DRAWN,
  CARDS_SOURCE,
  CARDS_TITLED,
  type CardDrawnData,
  type CardTitledData,
  drawnWrite,
  titledWrite,
} from "./events.js";
export { EXPRESSIONS, type Expression, expressionsFor } from "./expressions.js";
export { type CardFaces, CardFacesKey, type CardOccasion, type OccasionFace } from "./faces.js";
export { LEGACY_ITEMS, LEGACY_SERIES, type LegacyItem } from "./legacy.js";
export { CARDS_CATALOGUE_SQL, cardsSchema } from "./migrations.js";
export {
  CardsKey,
  CardsModule,
  type CardsModuleOptions,
  DRAW_EVERY_MS,
  KEEPSAKE_EVERY_MS,
  KEEPSAKE_FIRST_MS,
  KEEPSAKES_PER_PASS,
  PictureCardsKey,
  SETTLE_EVERY_MS,
} from "./module.js";
export { type Moment, type MomentRefusal, MomentStore } from "./moments.js";
export { cardNotes, pictureNote } from "./notes.js";
export {
  type CardPictureKind,
  type DayIdea,
  PICTURE_KINDS,
  type PictureArtist,
  PictureArtistKey,
  type PictureIdea,
} from "./picture-artist.js";
export {
  type Luck,
  type StarOdds,
  type StarRules,
  type Stars,
  shownPercents,
  starChances,
  starOdds,
} from "./picture-draw.js";
export {
  FaceSchema,
  type InboxProblem,
  PictureFiles,
  type PictureImage,
  PictureTitleSchema,
} from "./picture-files.js";
export {
  formProblems,
  PICTURE_FORM_GUIDE,
  PICTURE_NEGATIVE,
  PICTURE_SIZE,
  type PictureForm,
  PictureFormSchema,
  picturePrompt,
} from "./picture-prompt.js";
export {
  EXCHANGE_COPIES,
  type Picture,
  type PictureCopy,
  type PicturePatch,
  type PictureStars,
  type PictureState,
  PictureStore,
  type WaitingCopy,
} from "./picture-store.js";
export {
  canExchange,
  type DrawingNow,
  type DrawRefusal,
  type DrawResult,
  type ExchangeResult,
  type OwnedPicture,
  type PictureCollection,
  type PictureOdds,
  PictureService,
  type PictureServiceOptions,
  SETTLE_GRACE_MS,
  SEVERAL,
  type SettleResult,
  type SeveralResult,
} from "./pictures.js";
export {
  type CardPortrait,
  CardPortraitKey,
  PORTRAIT_POSES,
  type PortraitInput,
  portraitPose,
} from "./portrait.js";
export {
  cacheBytes,
  PortraitCache,
  type PortraitCacheOptions,
  type SweepResult,
} from "./portrait-cache.js";
export { cardRelationship } from "./relationship.js";
export {
  type CardsCardRow,
  type CardsPartRow,
  cardsCard,
  cardsCopy,
  cardsDex,
  cardsDrop,
  cardsKeepsake,
  cardsLegacy,
  cardsLuck,
  cardsMilestone,
  cardsMoment,
  cardsParts,
  cardsPicture,
  cardsPity,
  cardsTally,
  cardsTitles,
  cardsWishlist,
} from "./schema.js";
export { newSerial } from "./serial.js";
export {
  CardService,
  type CardServiceOptions,
  type DexPart,
  type DexView,
  dayStart,
  type FreeResult,
} from "./service.js";
export {
  CARD_KINDS,
  type CardFace,
  type CardField,
  type CardKind,
  type CardRecord,
  type CardRelationship,
  CardStore,
  type CardTitle,
  cardsTables,
  type DexEntry,
  FORGOTTEN_CLAIMER,
  type IssuedCard,
  type IssueInput,
  issueKey,
  KEEPSAKE_LINE_TRIES,
  milestoneTier,
  type PendingCard,
} from "./store.js";
export {
  CARD_REASONS,
  type CardCharge,
  type CardPayer,
  type CardWallet,
  CardWalletKey,
} from "./wallet.js";
