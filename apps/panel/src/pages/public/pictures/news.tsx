// Whoever is logged in is told, on any of her pages, when she has finished the picture she draws for
// them, also of one finished while they were away: a notice that stays until it is pressed or closed,
// and a press shows the picture as it deserves. It also holds the stage a draw is shown on, which may
// be opened from anywhere (`show/store.ts`).

import { lazy, Suspense, useCallback, useEffect, useRef } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { describeError } from "@/api/http";
import { useApi } from "@/app/connection";
import { notify } from "@/lib/notify";
import { WORLD } from "@/lib/world";
import { newKey, useWallet } from "../spend";
import { useDraw, usePictures, usePutPictures } from "./data";
import { type OnStage, stage, useStage } from "./show/store";

const load = () => import("./show/Show");
const Show = lazy(load);
/** Fetches the stage before it is needed. */
export const preloadShow = () => void load().catch(() => undefined);

const NOTICE = "five-star-ready";

/** Opens the stage at once and draws; the star falls when the Core has answered. */
export function useDrawOnStage() {
  const draw = useDraw();
  const { mutate } = draw;
  const start = useCallback(
    (count: 1 | 10) => {
      const key = newKey();
      stage.put({ kind: "draw", key, count, drawn: null });
      mutate(
        { key, count },
        {
          onSuccess: (drawn) => {
            if (stage.now()?.key === key) stage.put({ kind: "draw", key, count, drawn });
          },
          onError: (e) => {
            if (stage.now()?.key === key) stage.close();
            notify.info(describeError(e));
          },
        },
      );
    },
    [mutate],
  );
  return { start, busy: draw.isPending };
}

function Stage({ show }: { show: OnStage }) {
  const api = useApi();
  const mine = usePictures().data;
  const currency = useWallet().data?.currency ?? WORLD.currency;
  const { start } = useDrawOnStage();
  const put = usePutPictures();
  const { mutate: open } = useMutation({
    mutationFn: (serial: string) => api.rpc.pictures.open({ params: { serial } }),
    retry: 3,
    retryDelay: 4_000,
    onSuccess: put,
  });
  if (!mine) return null;
  return (
    <Suspense fallback={<div className="fixed inset-0 z-50 bg-[#05070e]" />}>
      <Show key={show.key + show.kind} show={show} mine={mine} currency={currency} onClose={stage.close} onAgain={start} onSeen={open} onReveal={stage.reveal} onBack={stage.back} />
    </Suspense>
  );
}

export function PictureNews() {
  const mine = usePictures().data;
  const show = useStage();
  /** Told on this page load already. */
  const told = useRef(new Set<string>());
  const ready = mine?.ready;
  const busy = show !== null;

  useEffect(() => {
    if (busy) {
      toast.dismiss(NOTICE);
      return;
    }
    const first = ready?.[0];
    if (!ready || !first) {
      toast.dismiss(NOTICE);
      return;
    }
    if (ready.every((r) => told.current.has(r.serial))) return;
    for (const r of ready) told.current.add(r.serial);
    preloadShow();
    toast(ready.length > 1 ? `你有 ${ready.length} 張五星畫好了` : "你的五星畫好了", {
      id: NOTICE,
      duration: Number.POSITIVE_INFINITY,
      closeButton: true,
      classNames: { actionButton: "h-9! px-4! text-[13px]!" },
      action: { label: "看", onClick: () => stage.reveal(first.serial) },
    });
  }, [ready, busy]);

  useEffect(
    () => () => {
      stage.close();
      toast.dismiss(NOTICE);
    },
    [],
  );
  return show && <Stage show={show} />;
}
