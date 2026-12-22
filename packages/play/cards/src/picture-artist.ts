// The port her own five-star pictures are thought of through (`PictureArtistKey`): someone draws a
// five-star card, the copy is theirs at once, and the picture is made after that, one for each. The
// api, which knows what she may show of a person, has her think of the picture; the cards keep the
// idea with the copy and have the drawing service draw it. Without a provider a copy waits.

import { type PersonId, serviceKey } from "@miyoria/types";
import type { PictureForm } from "./picture-prompt.js";

/** What a picture shows: her day, a trip, something that happened in the group, or one person's own. */
export const PICTURE_KINDS = ["daily", "trip", "moment", "own"] as const;
export type CardPictureKind = (typeof PICTURE_KINDS)[number];

/** A picture she thought of, to be drawn. */
export interface PictureIdea {
  title: string;
  kind: CardPictureKind;
  form: PictureForm;
}

export interface PictureArtist {
  /**
   * A picture for `person`. A failure is thrown and the cards ask again later; `signal` ends it
   * when the module stops.
   */
  think(asked: { person: PersonId; signal: AbortSignal }): Promise<PictureIdea>;
}

export const PictureArtistKey = serviceKey<PictureArtist>("PictureArtist");
