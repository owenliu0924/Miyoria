// The pool of card pictures as the owner reviews it: the list, one picture's file, how it is named.

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { AdminPicture, AdminPictures } from "@miyoria/contracts/api";
import { isNotProvided } from "@/api/http";
import { useApi, useConnection } from "@/app/connection";
import type { PictureCardFace } from "@/pages/public/pictures/PictureCard";

export const POOL = ["pictures", "pool"] as const;

export type PictureState = AdminPicture["state"];

export const STATE_LABEL: Record<PictureState, string> = { review: "待看", approved: "可以抽", retired: "收起來" };
export const STATE_EMPTY: Record<PictureState, string> = {
  review: "沒有待看的圖",
  approved: "還沒有可以抽的圖",
  retired: "沒有收起來的圖",
};
export const KIND_LABEL: Record<AdminPicture["kind"], string> = { daily: "日常", trip: "旅行", moment: "群裡的事", own: "只畫給一個人" };

export const numberText = (n: number) => `No.${String(n).padStart(2, "0")}`;

export function faceOf(p: AdminPicture): PictureCardFace {
  return {
    stars: p.stars,
    title: p.title,
    note: p.happened_at?.replaceAll("-", ".") ?? KIND_LABEL[p.kind],
    number: numberText(p.number),
    face_x: p.face_x,
    face_y: p.face_y,
  };
}

export function usePool(everyMs: number | false = false) {
  const api = useApi();
  return useQuery({
    queryKey: POOL,
    queryFn: ({ signal }): Promise<AdminPictures> => api.rpc.picturesAdmin.list({}, { signal }),
    retry: (n, e) => !isNotProvided(e) && n < 2,
    refetchInterval: everyMs,
  });
}

/** An address for one picture's file, fetched with the panel's headers: an `<img>` cannot send a token. */
export function usePictureSrc(id: string, wanted = true): string | null {
  const { client } = useConnection();
  const file = useQuery({
    queryKey: ["pictures", "image", id],
    queryFn: ({ signal }) => client.download("GET", `/api/pictures/${encodeURIComponent(id)}/image`, { signal }),
    enabled: wanted,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const [src, setSrc] = useState<string | null>(null);
  const blob = file.data?.blob;
  useEffect(() => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    setSrc(url);
    return () => {
      URL.revokeObjectURL(url);
      setSrc(null);
    };
  }, [blob]);
  return src;
}
