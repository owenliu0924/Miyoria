// The cards' events on the event log (`CARDS_EVENTS` of `@miyoria/contracts/events`):
// a card given, a series completed, a picture card drawn, a moment offered and bought, and a picture
// done that was drawn for one person. Each is appended in the transaction that writes its row, as
// the heart appends `heart.changed` with its row. Their scope (the person's DM) and tier (a year)
// are the definitions'.

import {
  CardDrawn,
  type CardDrawnData,
  CardMomentBought,
  type CardMomentBoughtData,
  CardMomentOffered,
  type CardMomentOfferedData,
  CardPictureDrawn,
  type CardPictureDrawnData,
  CardPictureReady,
  type CardPictureReadyData,
  CardTitled,
  type CardTitledData,
} from "@miyoria/contracts/events";
import type { EventWrite } from "@miyoria/store";
import { newId, type Timestamp } from "@miyoria/types";

/** What the cards write to the log as (the module's id). */
export const CARDS_SOURCE = "cards";

export const CARDS_DRAWN = CardDrawn.type;
export const CARDS_TITLED = CardTitled.type;

export type { CardDrawnData, CardTitledData };

export function drawnWrite(data: CardDrawnData, at: Timestamp): EventWrite {
  return {
    draft: { id: newId(), at, type: CardDrawn.type, v: CardDrawn.v, person_id: data.person, data },
    source: CARDS_SOURCE,
  };
}

export function titledWrite(data: CardTitledData, at: Timestamp): EventWrite {
  return {
    draft: {
      id: newId(),
      at,
      type: CardTitled.type,
      v: CardTitled.v,
      person_id: data.person,
      data,
    },
    source: CARDS_SOURCE,
  };
}

export function pictureDrawnWrite(data: CardPictureDrawnData, at: Timestamp): EventWrite {
  const { type, v } = CardPictureDrawn;
  return {
    draft: { id: newId(), at, type, v, person_id: data.person, data },
    source: CARDS_SOURCE,
  };
}

export function pictureReadyWrite(data: CardPictureReadyData, at: Timestamp): EventWrite {
  const { type, v } = CardPictureReady;
  return {
    draft: { id: newId(), at, type, v, person_id: data.person, data },
    source: CARDS_SOURCE,
  };
}

export function momentOfferedWrite(data: CardMomentOfferedData, at: Timestamp): EventWrite {
  const { type, v } = CardMomentOffered;
  return {
    draft: { id: newId(), at, type, v, person_id: data.person, data },
    source: CARDS_SOURCE,
  };
}

export function momentBoughtWrite(data: CardMomentBoughtData, at: Timestamp): EventWrite {
  const { type, v } = CardMomentBought;
  return {
    draft: { id: newId(), at, type, v, person_id: data.person, data },
    source: CARDS_SOURCE,
  };
}
