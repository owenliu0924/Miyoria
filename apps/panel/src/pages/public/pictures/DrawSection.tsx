// 抽卡: one card for fish coins. Three and four stars show at once; five stars she draws then and
// there, first as pencil tries, then by hand once the picture has come.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { CardPicture, MemberPictures } from "@miyoria/contracts/api";
import { describeError } from "@/api/http";
import { useApi } from "@/app/connection";
import { EmptyLine, ErrorLine, SkeletonRows } from "@/components/query-state";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { fmtInt } from "@/lib/format";
import { notify } from "@/lib/notify";
import { WORLD } from "@/lib/world";
import { newKey, usePatchWallet, useWallet } from "../spend";
import { PICTURE_ODDS, PICTURES, pictureUrl, usePictures } from "./data";
import { HandDrawing } from "./HandDrawing";
import { CardStage, DownloadPicture, LargeCard } from "./Viewer";

/** What each star means, with its chance. */
function Odds() {
  const api = useApi();
  const odds = useQuery({ queryKey: PICTURE_ODDS, queryFn: ({ signal }) => api.rpc.pictures.odds(undefined, { signal }) });
  const about: Record<number, string> = { 3: "她的日常和旅行", 4: "群裡真的發生過的事", 5: "抽到才畫,只有你有" };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost">機率</Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 text-sm">
        {odds.isPending ? (
          <SkeletonRows count={3} />
        ) : odds.isError ? (
          <ErrorLine error={odds.error} onRetry={() => void odds.refetch()} />
        ) : (
          <dl className="grid grid-cols-[auto_1fr_auto] gap-x-3 gap-y-2">
            {[...odds.data.stars]
              .sort((a, b) => b.stars - a.stars)
              .map((s) => (
                <div key={s.stars} className="contents">
                  <dt className="tabular-nums">{s.stars} 星</dt>
                  <dd className="text-muted-foreground">{about[s.stars]}</dd>
                  <dd className="text-right tabular-nums">{s.shown}%</dd>
                </div>
              ))}
          </dl>
        )}
      </PopoverContent>
    </Popover>
  );
}

const certain = (n: number, stars: string) => (n <= 1 ? `下一張一定是 ${stars}` : `${n} 張內一定有 ${stars}`);

/** What is on the stage: a card, or one she draws, with the pictures they had before it. */
type Shown = { picture: CardPicture } | { before: ReadonlySet<string> };

/** Five stars: the wait, then the picture drawn, then the card. */
function BeingDrawn({ before, mine, onClose }: { before: ReadonlySet<string>; mine: MemberPictures; onClose: () => void }) {
  const picture = mine.pictures.find((p) => p.stars === 5 && !before.has(p.id));
  const [done, setDone] = useState(false);
  if (picture && done) {
    return (
      <CardStage title={picture.title} onClose={onClose} foot={<DownloadPicture id={picture.id} />}>
        <LargeCard picture={picture} />
      </CardStage>
    );
  }
  return (
    <CardStage
      title="五星"
      onClose={onClose}
      foot={<p className="text-center text-sm text-white/80">{picture ? "畫好了" : "五星!她正在畫給你,要幾分鐘。先離開也可以,畫好會在收藏裡。"}</p>}
    >
      <HandDrawing
        src={picture ? pictureUrl(picture.id) : null}
        face={picture && { x: picture.face_x, y: picture.face_y }}
        label={picture ? "她把圖畫完" : "她在打草稿"}
        onDone={() => setDone(true)}
      />
    </CardStage>
  );
}

export function DrawSection() {
  const api = useApi();
  const client = useQueryClient();
  const mine = usePictures();
  const currency = useWallet().data?.currency ?? WORLD.currency;
  const wallet = usePatchWallet();
  const [shown, setShown] = useState<Shown | null>(null);
  const draw = useMutation({
    mutationFn: (key: string) => api.rpc.pictures.draw({ body: { key } }),
    onSuccess: (r) => {
      const before = new Set(mine.data?.pictures.map((p) => p.id));
      setShown(r.picture ? { picture: r.picture } : { before });
      const { balance } = r;
      if (balance !== null) wallet.patch((w) => ({ ...w, balance }));
    },
    onError: (e) => notify.info(describeError(e)),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: PICTURES });
      void wallet.refresh();
    },
  });

  // The picture is fetched before the stage opens, not on it.
  useEffect(() => {
    if (shown && "picture" in shown) new Image().src = pictureUrl(shown.picture.id);
  }, [shown]);

  const m = mine.data;
  const short = m ? m.balance !== null && m.balance < m.price : false;
  const why = m && (!m.open ? "現在還沒有圖可以抽" : m.left === 0 ? "今天抽完了,明天再來" : short ? `還差 ${fmtInt(m.price - (m.balance ?? 0))} ${currency}` : null);
  const again = m && !why && (
    <Button variant="outline" busy={draw.isPending} onClick={() => draw.mutate(newKey())}>
      再抽一張 · {fmtInt(m.price)} {currency}
    </Button>
  );
  return (
    <Card aria-label="抽卡">
      <CardHeader>
        <CardTitle>抽卡</CardTitle>
      </CardHeader>
      {mine.isPending ? (
        <SkeletonRows count={2} />
      ) : !m ? (
        <ErrorLine error={mine.error} onRetry={() => void mine.refetch()} />
      ) : (
        <div className="grid justify-items-start gap-3">
          {m.open && (
            <p className="text-sm">
              {m.to4 !== null && `${certain(m.to4, "4 星以上")},`}
              {certain(m.to5, "5 星")}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={why !== null} busy={draw.isPending} onClick={() => draw.mutate(newKey())}>
              抽一張 · {fmtInt(m.price)} {currency}
            </Button>
            <Odds />
          </div>
          {why && <EmptyLine>{why}</EmptyLine>}
          {!why && m.left !== null && (
            <p className="text-xs text-muted-foreground tabular-nums">
              今天還能抽 {m.left} / {m.per_day} 張
            </p>
          )}
        </div>
      )}
      {shown && m && "before" in shown && <BeingDrawn before={shown.before} mine={m} onClose={() => setShown(null)} />}
      {shown && "picture" in shown && (
        <CardStage
          title={shown.picture.title}
          onClose={() => setShown(null)}
          foot={
            <>
              {again}
              <DownloadPicture id={shown.picture.id} />
            </>
          }
        >
          <LargeCard key={shown.picture.id} picture={shown.picture} />
        </CardStage>
      )}
    </Card>
  );
}
