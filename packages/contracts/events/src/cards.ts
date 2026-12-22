// The cards' record on the event log (docs/archive/design/v5-play.md §2, §6.3): every card she gives is one
// `cards.drawn`, appended in the transaction that writes the `cards_card` row, with whether the
// pity decided its rarity and which wished parts it has; completing a series of the dex is one
// `cards.titled`. Her inbox hears of the ones worth a word (a rare card, the pity, a wish, a title).
//
// A picture card drawn is one `cards.picture_drawn`, and one `cards.picture_ready` more when it has
// five stars and its picture, drawn afterwards, is done. A moment she offers to draw in a chat is one
// `cards.moment_offered`, and one `cards.moment_bought` when its person pays for it; its picture is
// done with the same `cards.picture_ready`.
//
// About one person, so scoped to her DM with them (`dm`): a card is for the person it was given
// to and never shown in a room. Kept a year (`long`) like the heart's evidence; the cards
// themselves are kept in `cards_card`. The envelope's `person_id` is the card's person.

import { z } from "zod";
import { defineEvent } from "./registry.js";

export const CardRaritySchema = z.enum(["N", "R", "SR", "SSR"]).meta({ id: "EventsCardRarity" });

/** A `cards.drawn` payload: one card given. */
export const CardDrawnSchema = z
  .object({
    /** `MYR-XXXX-XXXX-XXXX`. */
    serial: z.string(),
    person: z.string(),
    /** `daily`, `milestone`, `keepsake`, `drop`. */
    kind: z.string(),
    rarity: CardRaritySchema,
    /** The part ids, in slot order. */
    parts: z.array(z.string()),
    /** Her expression on it (chosen by the relationship). */
    expression: z.string(),
    /** Fish coins it cost. */
    price: z.number().int().nonnegative(),
    /** The pity decided its rarity. */
    pity_hit: z.boolean(),
    /** Cards in a row without SR or better after it. */
    pity_since: z.number().int().nonnegative(),
    /** Wished parts it has, in the wishlist's order. */
    wished: z.array(z.string()),
    /** Parts the person had never had before. */
    new_parts: z.array(z.string()),
  })
  .meta({ id: "EventsCardDrawn" });
export type CardDrawnData = z.output<typeof CardDrawnSchema>;

/** A `cards.titled` payload: a series of the dex completed. */
export const CardTitledSchema = z
  .object({
    person: z.string(),
    series: z.string(),
    /** The title it gave. */
    title: z.string(),
    /** The card that completed it. */
    serial: z.string(),
  })
  .meta({ id: "EventsCardTitled" });
export type CardTitledData = z.output<typeof CardTitledSchema>;

/** One card given. */
export const CardDrawn = defineEvent({
  type: "cards.drawn",
  v: 1,
  data: CardDrawnSchema,
  scope: "dm",
  tier: "long",
});

/** A series of the dex completed. */
export const CardTitled = defineEvent({
  type: "cards.titled",
  v: 1,
  data: CardTitledSchema,
  scope: "dm",
  tier: "long",
});

/** A `cards.picture_drawn` payload: one copy of a picture drawn. */
export const CardPictureDrawnSchema = z
  .object({
    /** `MYR-XXXX-XXXX-XXXX`. */
    serial: z.string(),
    person: z.string(),
    stars: z.number().int().min(3).max(5),
    /** `null`: five stars, its picture is drawn after this. */
    picture: z.string().nullable(),
    /** Fish coins it cost. */
    price: z.number().int().nonnegative(),
    /** A guarantee decided that it has more than three stars. */
    guaranteed: z.boolean(),
  })
  .meta({ id: "EventsCardPictureDrawn" });
export type CardPictureDrawnData = z.output<typeof CardPictureDrawnSchema>;

/** A `cards.picture_ready` payload: a copy drawn for one person got its picture. */
export const CardPictureReadySchema = z
  .object({
    serial: z.string(),
    person: z.string(),
    picture: z.string(),
    /** The moment it is of; `null`: a five-star card. */
    moment: z.string().nullable(),
  })
  .meta({ id: "EventsCardPictureReady" });
export type CardPictureReadyData = z.output<typeof CardPictureReadySchema>;

/** A `cards.moment_offered` payload: she offered to draw this moment for them. */
export const CardMomentOfferedSchema = z
  .object({
    moment: z.string(),
    person: z.string(),
    /** Fish coins it costs. */
    price: z.number().int().nonnegative(),
    /** When the offer ends (ISO 8601 UTC). */
    expires_at: z.string(),
  })
  .meta({ id: "EventsCardMomentOffered" });
export type CardMomentOfferedData = z.output<typeof CardMomentOfferedSchema>;

/** A `cards.moment_bought` payload: its person paid, and she is drawing it. */
export const CardMomentBoughtSchema = z
  .object({
    moment: z.string(),
    person: z.string(),
    /** The copy that gets the picture. */
    serial: z.string(),
    price: z.number().int().nonnegative(),
  })
  .meta({ id: "EventsCardMomentBought" });
export type CardMomentBoughtData = z.output<typeof CardMomentBoughtSchema>;

/** One picture card drawn. */
export const CardPictureDrawn = defineEvent({
  type: "cards.picture_drawn",
  v: 1,
  data: CardPictureDrawnSchema,
  scope: "dm",
  tier: "long",
});

/** A copy drawn for one person got its picture. */
export const CardPictureReady = defineEvent({
  type: "cards.picture_ready",
  v: 1,
  data: CardPictureReadySchema,
  scope: "dm",
  tier: "long",
});

/** A moment she offered to draw. */
export const CardMomentOffered = defineEvent({
  type: "cards.moment_offered",
  v: 1,
  data: CardMomentOfferedSchema,
  scope: "dm",
  tier: "long",
});

/** A moment its person paid for. */
export const CardMomentBought = defineEvent({
  type: "cards.moment_bought",
  v: 1,
  data: CardMomentBoughtSchema,
  scope: "dm",
  tier: "long",
});

/** The cards' log types. */
export const CARDS_EVENTS = [
  CardDrawn,
  CardTitled,
  CardPictureDrawn,
  CardPictureReady,
  CardMomentOffered,
  CardMomentBought,
] as const;
