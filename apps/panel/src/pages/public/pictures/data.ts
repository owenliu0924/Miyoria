// The picture cards of a member: what they have, what can be drawn, and how a picture is named.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CardPicture, DrawPictureRequest, MemberPictures, OwnedPicture } from "@miyoria/contracts/api";
import { isApiError } from "@/api/http";
import { useApi } from "@/app/connection";
import { FINAL } from "@/app/query-client";
import { usePatchWallet } from "../spend";
import type { PictureCardFace } from "./PictureCard";

export const PICTURES = ["member", "pictures"] as const;
export const PICTURE_HISTORY = ["member", "pictures", "history"] as const;
export const PICTURE_ODDS = ["public", "pictures", "odds"] as const;

export type Kind = CardPicture["kind"];
export type Slot = MemberPictures["slots"][number];

/** Copies an exchange takes; one more stays with them. */
export const EXCHANGE_COPIES = 3;

export const KIND_LABEL: Record<Kind, string> = { daily: "日常", trip: "旅行", moment: "群裡的事", own: "只畫給我的" };
const KINDS: readonly Kind[] = ["daily", "trip", "moment", "own"];

export const pictureUrl = (id: string) => `/api/member/pictures/${encodeURIComponent(id)}/image`;
/** The picture the page shows of what can be drawn, theirs or not. */
export const featuredUrl = (id: string) => `/api/member/pictures/featured/image?of=${encodeURIComponent(id)}`;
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

/** What she is still to draw. */
export type Waiting = MemberPictures["drawing"][number];

/** Seconds one drawing takes on the machine that draws. */
const DRAWING_S = 160;

/** How long it still takes, as far as anybody can say. */
export function waitText(w: Waiting, paused: boolean, now: number): string {
  if (paused) return "畫圖先暫停了,之後會接著畫";
  if (w.late) return "這次比較久,畫好會告訴你";
  const minutes = (s: number) => Math.max(1, Math.ceil(s / 60 - 0.2));
  if (w.started_at === null && w.ahead > 0) return `前面還有 ${w.ahead} 張,大約還要 ${minutes((w.ahead + 1) * DRAWING_S)} 分鐘`;
  const left = DRAWING_S - Math.max(0, now - Date.parse(w.started_at ?? w.created_at)) / 1000;
  if (left <= 0) return "比平常久一點,她還在畫";
  return left < 25 ? "快畫好了" : `大約還要 ${minutes(left)} 分鐘`;
}

/** Whether nobody draws now: it is switched off, or could not be drawn and waits. */
export const isResting = (w: Waiting | undefined, paused: boolean) => paused || (w?.late === true && w.started_at === null);

/** How often the page asks: often while she draws, now and then when nobody can say how long. */
function askEvery(data: MemberPictures | undefined, error: unknown): number | false {
  if (!data) return isApiError(error) && FINAL.has(error.kind) ? false : 30_000;
  if (data.drawing.length === 0) return false;
  return data.paused || data.drawing.every((w) => w.late) ? 60_000 : 8_000;
}

/**
 * Their pictures. While she draws for them it asks again, behind another tab too, so that they can
 * be told; and at once when they come back, since a phone asleep asks nothing.
 */
export function usePictures() {
  const api = useApi();
  return useQuery({
    queryKey: PICTURES,
    queryFn: ({ signal }) => api.rpc.pictures.mine(undefined, { signal }),
    retry: (n, e) => !(isApiError(e) && FINAL.has(e.kind)) && n < 2,
    refetchInterval: (q) => askEvery(q.state.data, q.state.error),
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: (q) => ((q.state.data?.drawing.length ?? 0) > 0 ? "always" : true),
  });
}

/** Puts a page an answer brought in place of the one kept: nothing has to be asked again. */
export function usePutPictures() {
  const client = useQueryClient();
  return (mine: MemberPictures) => {
    void client.cancelQueries({ queryKey: PICTURES });
    client.setQueryData(PICTURES, mine);
    void client.invalidateQueries({ queryKey: PICTURE_HISTORY });
  };
}

/** Draws one or ten. Its answer says everything: the cards, their page after it, and the coins. */
export function useDraw() {
  const api = useApi();
  const put = usePutPictures();
  const wallet = usePatchWallet();
  return useMutation({
    mutationFn: (body: DrawPictureRequest) => api.rpc.pictures.draw({ body }),
    onSuccess: ({ mine, balance }) => {
      put(mine);
      if (balance !== null) wallet.patch((w) => ({ ...w, balance }));
    },
  });
}
