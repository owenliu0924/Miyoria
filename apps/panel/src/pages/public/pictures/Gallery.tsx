// 收藏: every picture there is, theirs in colour and the others as dark places with their number.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { MemberPictures } from "@miyoria/contracts/api";
import { describeError } from "@/api/http";
import { useApi } from "@/app/connection";
import { ConfirmDialog } from "@/components/confirm";
import { EmptyLine, ErrorLine, SkeletonRows } from "@/components/query-state";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Segmented } from "@/components/ui/segmented";
import { notify } from "@/lib/notify";
import { EXCHANGE_COPIES, faceOf, isResting, type Kind, KIND_LABEL, kindsOf, numberText, PICTURES, type Place, pictureUrl, placesOf, spareOf, usePictures } from "./data";
import { HandDrawing } from "./HandDrawing";
import { PictureCard, Stars } from "./PictureCard";
import { stage } from "./show/store";
import { CardStage, DownloadPicture, LargeCard } from "./Viewer";

const PRESS = "relative block w-full rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Empty({ place, onSwap }: { place: Place; onSwap: (() => void) | null }) {
  const inside = (
    <span className="grid aspect-[5/7] w-full content-center justify-items-center gap-1.5 rounded-lg bg-black/35 text-muted-foreground">
      <span className="text-sm tabular-nums">{numberText(place.number)}</span>
      <Stars n={place.stars} className="flex gap-0.5 [&_svg]:size-3" />
      {onSwap && <span className="mt-1 text-xs text-primary">可以換</span>}
    </span>
  );
  if (!onSwap) return inside;
  return (
    <button type="button" className={PRESS} aria-label={`用多的卡換 ${numberText(place.number)}`} onClick={onSwap}>
      {inside}
    </button>
  );
}

/** A place she has not filled yet, or has and they have not looked. */
function Paper({ label, children, resting, onOpen }: { label: string; children: string; resting: boolean; onOpen: (() => void) | null }) {
  const inside = (
    <>
      <HandDrawing src={null} star resting={resting} label={label} className="rounded-lg" />
      <span className="absolute inset-x-2 bottom-3 text-center text-xs text-[#1d2136] [text-shadow:none]">{children}</span>
    </>
  );
  if (!onOpen) return <span className="relative block">{inside}</span>;
  return (
    <button type="button" className={PRESS} onClick={onOpen}>
      {inside}
    </button>
  );
}

function Places({ mine }: { mine: MemberPictures }) {
  const api = useApi();
  const client = useQueryClient();
  const [kind, setKind] = useState<Kind | "all">("all");
  const [open, setOpen] = useState<string | null>(null);
  const [want, setWant] = useState<Place | null>(null);
  const unseen = new Set(mine.ready.map((r) => r.picture.id));
  const places = placesOf(mine).filter((p) => !unseen.has(p.id));
  const spare = spareOf(mine);
  const kinds = kindsOf(places);
  const swap = useMutation({
    mutationFn: (body: { picture: string; want: string }) => api.rpc.pictures.exchange({ body }),
    onSuccess: async (r) => {
      setWant(null);
      await client.invalidateQueries({ queryKey: PICTURES });
      if (r.picture) setOpen(r.picture.id);
    },
    onError: (e) => {
      setWant(null);
      notify.info(describeError(e));
    },
  });
  if (places.length + mine.ready.length + mine.drawing.length === 0) return <EmptyLine>還沒有卡</EmptyLine>;
  const large = mine.pictures.find((p) => p.id === open);
  return (
    <div className="grid gap-4">
      {kinds.length > 1 && (
        <Segmented
          label="種類"
          size="md"
          className="justify-self-start"
          value={kind}
          onChange={setKind}
          options={[{ value: "all", label: "全部" }, ...kinds.map((k) => ({ value: k, label: KIND_LABEL[k] }))]}
        />
      )}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 lg:gap-4">
        {(kind === "all" || kind === "own") && (
          <>
            {mine.ready.map((r) => (
              <li key={r.serial}>
                <Paper label="畫好了" resting onOpen={() => stage.reveal(r.serial)}>
                  畫好了,打開看
                </Paper>
              </li>
            ))}
            {mine.drawing.map((d) => (
              <li key={d.serial}>
                <Paper label="她正在畫" resting={isResting(d, mine.paused)} onOpen={d.stars === 5 ? () => stage.wait(d.serial) : null}>
                  {mine.paused ? "暫停中,之後會接著畫" : d.late ? "還要等一陣子" : "她正在畫"}
                </Paper>
              </li>
            ))}
          </>
        )}
        {places
          .filter((p) => kind === "all" || p.kind === kind)
          .map((p) => (
            <li key={p.id}>
              {p.have ? (
                <button type="button" className={PRESS} onClick={() => setOpen(p.id)}>
                  <PictureCard face={faceOf(p.have)} src={pictureUrl(p.id)} />
                  {p.have.count > 1 && (
                    <span className="absolute top-2 right-2 rounded bg-black/60 px-1.5 py-0.5 text-xs text-white tabular-nums">×{p.have.count}</span>
                  )}
                </button>
              ) : (
                <Empty place={p} onSwap={spare && p.stars === 3 ? () => setWant(p) : null} />
              )}
            </li>
          ))}
      </ul>
      {large && (
        <CardStage title={large.title} onClose={() => setOpen(null)} foot={<DownloadPicture id={large.id} />}>
          <LargeCard picture={large} />
        </CardStage>
      )}
      {spare && (
        <ConfirmDialog
          open={want !== null}
          onClose={() => setWant(null)}
          busy={swap.isPending}
          title={want ? `換 ${numberText(want.number)}` : ""}
          confirmLabel="換"
          onConfirm={() => want && swap.mutate({ picture: spare.id, want: want.id })}
        >
          會用掉 {EXCHANGE_COPIES} 張「{spare.title}」,你還會留著 {spare.count - EXCHANGE_COPIES} 張。
        </ConfirmDialog>
      )}
    </div>
  );
}

export function Gallery() {
  const mine = usePictures();
  const m = mine.data;
  const total = m && placesOf(m).length;
  return (
    <Card aria-label="收藏">
      <CardHeader>
        <CardTitle>
          收藏
          {m && total ? (
            <span className="ml-2 text-xs font-normal text-muted-foreground tabular-nums">
              集到 {m.pictures.length} 張,現在共有 {total} 張,她會繼續畫
            </span>
          ) : null}
        </CardTitle>
      </CardHeader>
      {mine.isPending ? <SkeletonRows count={4} /> : !m ? <ErrorLine error={mine.error} onRetry={() => void mine.refetch()} /> : <Places mine={m} />}
    </Card>
  );
}
