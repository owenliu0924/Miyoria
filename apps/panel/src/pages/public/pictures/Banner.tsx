// 抽卡: her snowfield at night with the newest picture in it, what the next draws are sure of, and the
// two buttons. The draw itself is on the stage (`show/Show.tsx`).

import { useQuery } from "@tanstack/react-query";
import { type CSSProperties, useEffect, useState } from "react";
import type { MemberPictures } from "@miyoria/contracts/api";
import { useApi } from "@/app/connection";
import { EmptyLine, ErrorLine, SkeletonRows } from "@/components/query-state";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { fmtInt } from "@/lib/format";
import { WORLD } from "@/lib/world";
import { useWallet } from "../spend";
import { faceOf, featuredUrl, PICTURE_HISTORY, PICTURE_ODDS, usePictures, waitText } from "./data";
import { preloadShow, useDrawOnStage } from "./news";
import { PictureCard, Stars } from "./PictureCard";
import { NightBack } from "./show/NightBack";
import { SoundButton } from "./show/SoundButton";
import { stage, useStage } from "./show/store";
import "./banner.css";

const ABOUT: Record<number, string> = { 3: "她的日常和旅行", 4: "群裡真的發生過的事", 5: "抽到才畫,只有你有" };
const LINK = "h-11 px-3 text-[13px] text-white/80 hover:text-white";

/** What each star means, with its chance, and what is certain. A star that cannot come is not named. */
function Odds() {
  const api = useApi();
  const [open, setOpen] = useState(false);
  const odds = useQuery({ queryKey: PICTURE_ODDS, queryFn: ({ signal }) => api.rpc.pictures.odds(undefined, { signal }), enabled: open });
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" className={LINK}>
          機率
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-76 p-4 text-sm">
        {odds.isPending ? (
          <SkeletonRows count={3} />
        ) : odds.isError ? (
          <ErrorLine error={odds.error} onRetry={() => void odds.refetch()} />
        ) : (
          <div className="grid gap-3">
            <dl className="grid grid-cols-[auto_1fr_auto] gap-x-3 gap-y-2">
              {odds.data.stars
                .filter((s) => s.percent > 0)
                .sort((a, b) => b.stars - a.stars)
                .map((s) => (
                  <div key={s.stars} className="contents">
                    <dt className="tabular-nums">{s.stars} 星</dt>
                    <dd className="text-muted-foreground">{ABOUT[s.stars]}</dd>
                    <dd className="text-right tabular-nums">{s.shown}%</dd>
                  </div>
                ))}
            </dl>
            <p className="text-xs text-muted-foreground tabular-nums">
              {odds.data.guarantee4 && `每 ${odds.data.guarantee4.within} 張內一定有四星以上,`}
              {odds.data.guarantee5.within} 張內一定有五星。十張一起抽,機率和一張一張抽一樣。
            </p>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

const day = new Intl.DateTimeFormat("zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

function HistoryRows() {
  const api = useApi();
  const history = useQuery({ queryKey: PICTURE_HISTORY, queryFn: ({ signal }) => api.rpc.pictures.history(undefined, { signal }) });
  if (history.isPending) return <SkeletonRows count={6} />;
  if (history.isError) return <ErrorLine error={history.error} onRetry={() => void history.refetch()} />;
  if (history.data.cards.length === 0) return <EmptyLine>還沒有抽過</EmptyLine>;
  return (
    <ul className="divide-y divide-line-soft">
      {history.data.cards.map((c) => (
        <li key={c.serial} className="flex items-center gap-3 py-2.5 text-sm" data-stars={c.stars}>
          <Stars n={c.stars} className="draw-history-stars flex w-20 shrink-0 [&_svg]:size-3.5" />
          {c.stars === 0 && <span className="w-20 shrink-0 text-xs text-muted-foreground">聊天時畫的</span>}
          <span className="min-w-0 flex-1 truncate">{c.title ?? "她正在畫"}</span>
          <time dateTime={c.got_at} className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {day.format(new Date(c.got_at))}
          </time>
        </li>
      ))}
    </ul>
  );
}

function History() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" className={LINK} onClick={() => setOpen(true)}>
        紀錄
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>抽到的卡</SheetTitle>
          </SheetHeader>
          <SheetBody>{open && <HistoryRows />}</SheetBody>
        </SheetContent>
      </Sheet>
    </>
  );
}

/** Why `count` cannot be drawn now; null: they can be. */
export function whyNot(m: MemberPictures, count: number, currency: string): string | null {
  if (m.paused) return "抽卡暫停中,之後會再開";
  if (!m.open) return "現在還沒有圖可以抽";
  if (m.left === 0) return "今天抽完了,明天再來";
  if (m.left !== null && m.left < count) return `今天只剩 ${m.left} 張可以抽`;
  if (m.balance !== null && m.balance < m.price * count) return `還差 ${fmtInt(m.price * count - m.balance)} ${currency}`;
  return null;
}

const within = (n: number, what: string) =>
  n <= 1 ? (
    <>下一張一定是{what}</>
  ) : (
    <>
      <b className="text-[1.45em] font-semibold tabular-nums">{n}</b> 張內一定有{what}
    </>
  );

/** The five-star picture they wait for, or that waits for them. */
function Theirs({ m }: { m: MemberPictures }) {
  const five = m.drawing.filter((d) => d.stars === 5).at(-1);
  const [now, setNow] = useState(() => Date.now());
  const waits = five !== undefined;
  useEffect(() => {
    if (!waits) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, [waits]);
  const done = m.ready[0];
  if (!done && !five) return null;
  return (
    <button
      type="button"
      onClick={() => (done ? stage.reveal(done.serial) : five && stage.wait(five.serial))}
      className="draw-theirs -mx-2 flex min-h-11 items-center gap-2 rounded-md px-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Stars n={1} className="flex [&_svg]:size-4" />
      <span className="underline decoration-white/35 underline-offset-4">{done ? "你的五星畫好了,打開看" : `你的五星:${five ? waitText(five, m.paused, now) : ""}`}</span>
    </button>
  );
}

export function Banner() {
  const mine = usePictures();
  const currency = useWallet().data?.currency ?? WORLD.currency;
  const { start, busy } = useDrawOnStage();
  const onStage = useStage() !== null;
  const m = mine.data;
  const shown = m?.featured ?? null;
  const [bad, setBad] = useState<string | null>(null);

  const why1 = m ? whyNot(m, 1, currency) : null;
  const why10 = m ? whyNot(m, 10, currency) : null;
  return (
    <section aria-label="抽卡" className="draw-banner -mx-4 -mt-5 sm:-mx-7">
      <NightBack resting={onStage} />
      {shown && bad !== shown.id && (
        <>
          <img
            className="draw-picture"
            src={featuredUrl(shown.id)}
            alt={shown.title}
            draggable={false}
            onError={() => setBad(shown.id)}
            style={{ "--fx": `${shown.face_x * 100}%`, "--fy": `${shown.face_y * 100}%` } as CSSProperties}
          />
          <PictureCard className="draw-card" face={faceOf(shown)} src={featuredUrl(shown.id)} live words={false} />
        </>
      )}
      <div className="draw-words">
        {mine.isPending ? (
          <SkeletonRows count={2} />
        ) : !m ? (
          <ErrorLine error={mine.error} onRetry={() => void mine.refetch()} />
        ) : (
          <>
            {shown && (
              <div className="grid gap-1.5">
                <Stars n={shown.stars} className="flex gap-0.5 text-white/90 [&_svg]:size-4 lg:[&_svg]:size-5" />
                <h2 className="draw-title">{shown.title}</h2>
              </div>
            )}
            {m.open && (
              <div className="grid gap-0.5 text-[15px] text-white/90">
                <p>{within(m.to5, "五星")}</p>
                {m.to4 !== null && m.to4 < m.to5 && <p className="text-white/75">{within(m.to4, "四星以上")}</p>}
              </div>
            )}
            <Theirs m={m} />
            <div className="grid gap-2">
              <div className="draw-buttons">
                <Button variant="outline" disabled={why1 !== null || busy} onPointerEnter={preloadShow} onClick={() => start(1)}>
                  <span>抽一張</span>
                  <small>
                    {fmtInt(m.price)} {currency}
                  </small>
                </Button>
                <Button disabled={why10 !== null || busy} onPointerEnter={preloadShow} onClick={() => start(10)}>
                  <span>抽十張</span>
                  <small>
                    {fmtInt(m.price * 10)} {currency}
                  </small>
                </Button>
              </div>
              {why1 ? (
                <p className="text-sm text-white/85">{why1}</p>
              ) : (
                <p className="text-xs text-white/70 tabular-nums">
                  {why10 && `抽十張${why10}`}
                  {why10 && m.left !== null && ","}
                  {m.left !== null && `今天還能抽 ${m.left} 張`}
                </p>
              )}
            </div>
            <div className="-ml-3 flex items-center">
              <Odds />
              <History />
              <SoundButton />
            </div>
          </>
        )}
      </div>
    </section>
  );
}
