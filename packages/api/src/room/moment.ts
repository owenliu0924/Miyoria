// The picture of this moment as somebody's room says it (`RoomState.moment`): the newest one she
// offered them here, from the cards' own table, so a reload or a restart finds it again. One offered
// in a DM on Discord is told there, not here; what they turned down or put away is their browser's
// to remember.

import { MEMBER_PICTURES_PATH, type RoomMoment } from "@miyoria/contracts/api";
import { PictureCardsKey } from "@miyoria/play/cards";
import { type AccountRef, accountRefString, type PersonId, roomAccount } from "@miyoria/types";
import type { ApiState } from "../state.js";

/** A picture leaves the stage by itself after this; it stays among theirs. */
const SHOWN_MS = 86_400_000;

export function roomMoment(
  state: ApiState,
  account: AccountRef,
  person: PersonId | null,
): RoomMoment | null {
  const moment = person === null ? null : state.optional(PictureCardsKey)?.latestMoment(person);
  if (moment == null || moment.state === "expired") return null;
  const here = roomAccount(moment.place);
  if (here === null || accountRefString(here) !== accountRefString(account)) return null;
  if (state.now() - Date.parse(moment.offered_at) > SHOWN_MS) return null;
  const picture = moment.copy?.picture ?? null;
  return {
    id: moment.id,
    state: moment.state === "bought" ? (picture === null ? "drawing" : "ready") : moment.state,
    price: moment.price,
    until: moment.expires_at,
    picture: picture && {
      title: picture.title,
      image: `${MEMBER_PICTURES_PATH}/${encodeURIComponent(picture.id)}/image`,
      face_x: picture.face_x,
      face_y: picture.face_y,
    },
  };
}
