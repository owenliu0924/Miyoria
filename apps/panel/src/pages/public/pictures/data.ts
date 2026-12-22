// The picture cards of a member: what they have, what can be drawn, and how a picture is named.

import { useQuery } from "@tanstack/react-query";
import type { CardPicture, MemberPictures, OwnedPicture } from "@miyoria/contracts/api";
import { isNotProvided } from "@/api/http";
import { useApi } from "@/app/connection";
import type { PictureCardFace } from "./PictureCard";

export const PICTURES = ["member", "pictures"] as const;
export const PICTURE_ODDS = ["public", "pictures", "odds"] as const;

export type Kind = CardPicture["kind"];
export type Slot = MemberPictures["slots"][number];

/** Copies an exchange takes; one more stays with them. */
export const EXCHANGE_COPIES = 3;

export const KIND_LABEL: Record<Kind, string> = { daily: "日常", trip: "旅行", moment: "群裡的事", own: "只畫給我的" };
const KINDS: readonly Kind[] = ["daily", "trip", "moment", "own"];

export const pictureUrl = (id: string) => `/api/member/pictures/${encodeURIComponent(id)}/image`;
export const numberText = (n: number) => `No.${String(n).padStart(2, "0")}`;

/** Five stars, and what she drew in the middle of a talk (no stars): one copy, one person. */
const onlyOne = (stars: number) => stars === 5 || stars === 0;
/** Where a picture stands among the others: what only they have comes first. */
const rank = (stars: number) => (onlyOne(stars) ? 5 : stars);

export function faceOf(p: CardPicture): PictureCardFace {
  return {
    stars: p.stars,
    title: p.title,
    note: p.happened_at?.replaceAll("-", ".") ?? KIND_LABEL[p.kind],
    number: onlyOne(p.stars) ? "1 / 1" : numberText(p.number),
    face_x: p.face_x,
    face_y: p.face_y,
  };
}

/** One place in the gallery: a picture they have, or one they have not. */
export type Place = { id: string; stars: number; kind: Kind; number: number; have: OwnedPicture | null };

/** Theirs and the empty places of the pool, most stars first, then by number. */
export function placesOf(m: MemberPictures): Place[] {
  const have: Place[] = m.pictures.map((p) => ({ id: p.id, stars: p.stars, kind: p.kind, number: p.number, have: p }));
  const known = new Set(have.map((p) => p.id));
  const empty = m.slots.filter((s) => !known.has(s.id)).map((s) => ({ id: s.id, stars: s.stars, kind: s.kind, number: s.number, have: null }));
  return [...have, ...empty].sort((a, b) => rank(b.stars) - rank(a.stars) || b.stars - a.stars || a.number - b.number);
}

export const kindsOf = (places: readonly Place[]) => KINDS.filter((k) => places.some((p) => p.kind === k));

/** The picture whose spare copies would go in an exchange: the one they have most of. */
export function spareOf(m: MemberPictures): OwnedPicture | null {
  const enough = m.pictures.filter((p) => p.stars === 3 && p.count > EXCHANGE_COPIES);
  return enough.sort((a, b) => b.count - a.count)[0] ?? null;
}

export function usePictures() {
  const api = useApi();
  return useQuery({
    queryKey: PICTURES,
    queryFn: ({ signal }) => api.rpc.pictures.mine(undefined, { signal }),
    retry: (n, e) => !isNotProvided(e) && n < 2,
    // While she draws one for them, look now and then.
    refetchInterval: (q) => ((q.state.data?.drawing.length ?? 0) > 0 ? 8_000 : false),
  });
}
