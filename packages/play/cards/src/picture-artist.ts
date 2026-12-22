// The port her own five-star pictures come through (`PictureArtistKey`): someone draws a five-star
// card, the copy is theirs at once, and the picture is drawn after that, one for each. The cards
// say for whom; the api, which knows what she may show of a person, thinks of the picture and has
// the drawing service make it. Without a provider a copy waits.

import { type JsonValue, type PersonId, serviceKey } from "@miyoria/types";

/** What a picture shows: her day, a trip, something that happened in the group, or one person's own. */
export const PICTURE_KINDS = ["daily", "trip", "moment", "own"] as const;
export type CardPictureKind = (typeof PICTURE_KINDS)[number];

/** A picture as it was drawn. */
export interface DrawnPicture {
  /** The image file (png, jpeg or webp); the cards write it to their folder. */
  image: Uint8Array;
  title: string;
  kind: CardPictureKind;
  /** What it was drawn from, kept with the picture. */
  form: JsonValue;
  /** The centre of her face, 0 to 1 from the left and the top; left out: the usual place. */
  face_x?: number;
  face_y?: number;
}

export interface PictureArtist {
  /**
   * Draws the picture of the copy with serial `copy` for `person`. A failure is thrown and the
   * cards ask again later; `signal` ends it when the module stops.
   */
  drawFor(asked: { copy: string; person: PersonId; signal: AbortSignal }): Promise<DrawnPicture>;
}

export const PictureArtistKey = serviceKey<PictureArtist>("PictureArtist");
