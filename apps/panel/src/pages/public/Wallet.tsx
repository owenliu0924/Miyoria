// The coin wallet on someone's own page: the check-in with today's fortune slip and feeding her
// (今天), the balance, how to earn and recent (the coins' tab), the card frames (卡片) and the line
// on her screen (和她玩). Everything is what `GET /api/member/wallet` answers; a Core without the
// route shows one line, and someone she does not know sees one line.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import type { FeedItem, FeedResult, ShopItem, SpendResult, WalletView } from "@miyoria/contracts/api";
import { isNotProvided } from "@/api/http";
import { useApi } from "@/app/connection";
import { ConfirmDialog } from "@/components/confirm";
import { EmptyLine, ErrorLine, SkeletonRows } from "@/components/query-state";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { fmtInt, fmtRelative } from "@/lib/format";
import { notify } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { FRAME_SWATCH, frameName, isUniqueFrame } from "./card";
import { Board, Bounties, FORTUNE, useFortuneToday } from "./Extras";
import { FortuneSlip } from "./FortuneSlip";
import { newKey, priceText, say, usePatchWallet, useWallet } from "./spend";

const SCREEN_MAX = 60;

export const STRANGER_LINE = "她還不認識你,先和她說說話吧";

const HUNGRY: Record<string, string> = { ok: "還好", hungry: "有點餓", starving: "很餓" };
const FEED_LABEL: Record<string, string> = { rice: "一碗白飯", big_bowl: "鋼盆", dessert: "甜點" };
const FRAME_LABEL: Record<string, string> = { sakura: "櫻花", abyss: "深海", gold: "金框" };

// ---------------------------------------------------------------------------
// today

/** The check-in, and today's slip: bought with it (or alone after it) and read right here. */
function Checkin({ w }: { w: WalletView }) {
  const api = useApi();
  const { patch, refresh } = usePatchWallet();
  const client = useQueryClient();
  const fortuneId = useId();
  // The fortune slip is a paid add-on of the check-in: asked with it, today's slip comes in its answer.
  const [withFortune, setWithFortune] = useState(false);
  const slipOffer = w.shop.find((s) => s.id === "fortune");
  // Offered until today's slip exists (and only where the Core answers for it).
  const today = useFortuneToday().data;
  const slip = today?.fortune ?? null;
  const slipOpen = slipOffer !== undefined && today !== undefined && slip === null;
  const checkin = useMutation({
    mutationFn: (fortune: boolean) => api.rpc.wallet.checkin({ body: fortune ? { fortune: true } : {} }),
    onSuccess: (r) => {
      if (r.fortune) {
        const drawn = r.fortune;
        client.setQueryData(FORTUNE, (old: { fortune: unknown; price: number } | undefined) => (old ? { ...old, fortune: drawn } : old));
      }
      if (r.fortune_note) notify.info(r.fortune_note);
      patch((v) => ({
        ...v,
        balance: r.balance,
        streak: r.streak,
        checked_in_today: true,
        today_earned: v.today_earned + r.gained,
      }));
      setWithFortune(false);
      // A day checked in already buys the slip alone: `gained` is 0 then.
      if (r.gained > 0) notify.ok(`簽到了,+${fmtInt(r.gained)} ${w.currency}`);
      else if (r.fortune) notify.ok("今天的籤詩來了");
      void refresh();
    },
    onError: (e) => {
      notify.error(e);
      void refresh();
    },
  });
  const checkinLine = w.earn.find((e) => e.reason === "checkin");
  return (
    <div className="grid gap-3">
      <div className="grid gap-1.5">
        <Button disabled={w.checked_in_today} busy={checkin.isPending} onClick={() => checkin.mutate(withFortune && slipOpen)}>
          {w.checked_in_today ? "今天已簽到" : `簽到${checkinLine ? ` +${fmtInt(checkinLine.amount)}` : ""}`}
        </Button>
        {slipOpen && !w.checked_in_today && (
          <div className="flex items-center gap-2">
            <Switch id={fortuneId} checked={withFortune} disabled={!slipOffer.available || checkin.isPending} onCheckedChange={setWithFortune} />
            <label htmlFor={fortuneId} className="text-xs text-muted-foreground">
              加買今日籤詩 · {priceText(slipOffer.price, w.currency)}
            </label>
          </div>
        )}
        {slipOpen && w.checked_in_today && (
          <Button
            variant="outline"
            disabled={!slipOffer.available || checkin.isPending}
            title={slipOffer.available ? undefined : (slipOffer.why ?? undefined)}
            busy={checkin.isPending}
            onClick={() => checkin.mutate(true)}
          >
            買今日籤詩 · {priceText(slipOffer.price, w.currency)}
          </Button>
        )}
        {w.streak > 0 && <p className="text-xs text-muted-foreground">連續簽到 {w.streak} 天</p>}
      </div>
      {slip && (
        <section aria-label="今日籤詩" className="grid gap-2">
          <h3 className="text-[13px] font-medium">今日籤詩</h3>
          <FortuneSlip fortune={slip} />
        </section>
      )}
    </div>
  );
}

/** 簽到: the first thing of the day, and where a missing wallet or a stranger is told so. */
export function CheckinCard() {
  const wallet = useWallet();
  let body: React.ReactNode;
  if (wallet.isPending) body = <SkeletonRows count={2} />;
  else if (wallet.isError) {
    body = isNotProvided(wallet.error) ? (
      <EmptyLine>這個 Core 還沒有錢包</EmptyLine>
    ) : (
      <ErrorLine error={wallet.error} onRetry={() => void wallet.refetch()} />
    );
  } else if (!wallet.data.can_earn) body = <EmptyLine>{STRANGER_LINE}</EmptyLine>;
  else body = <Checkin w={wallet.data} />;
  return (
    <Card aria-label="簽到">
      <CardHeader>
        <CardTitle>簽到</CardTitle>
      </CardHeader>
      {body}
    </Card>
  );
}

function Feed({ w }: { w: WalletView }) {
  const api = useApi();
  const { patch, refresh } = usePatchWallet();
  const [fed, setFed] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const feed = useMutation({
    mutationFn: (item: FeedItem) => api.rpc.wallet.feed({ headers: { "idempotency-key": newKey() }, body: { item, count: 1 } }),
    onSuccess: (r: FeedResult, item) => {
      patch((v) => ({ ...v, balance: r.balance }));
      if (r.accepted) {
        notify.ok(r.message);
        clearTimeout(timer.current);
        setFed(item);
        timer.current = setTimeout(() => setFed(null), 1400);
      } else {
        notify.info(r.message);
      }
      void refresh();
    },
    onError: (e) => {
      notify.error(e);
      void refresh();
    },
  });
  const feeds = w.shop.filter((s) => s.kind === "feed");
  if (feeds.length === 0) return null;
  return (
    <Card aria-label="餵她">
      <CardHeader>
        <CardTitle>餵她</CardTitle>
      </CardHeader>
      {w.hungry && <p className="text-[13px] text-muted-foreground">{w.hungry === "full" ? "今天餵她的份用完了,明天再餵" : `她現在:${HUNGRY[w.hungry] ?? w.hungry}`}</p>}
      <div className="grid grid-cols-3 gap-1.5">
        {feeds.map((s) => (
          <Button
            key={s.id}
            variant="outline"
            title={s.available ? undefined : (s.why ?? undefined)}
            disabled={!s.available || feed.isPending}
            onClick={() => feed.mutate(s.id as FeedItem)}
            className={cn("h-auto flex-col gap-0.5 px-1 py-2 whitespace-normal", fed === s.id && "wallet-press")}
          >
            <span>{FEED_LABEL[s.id] ?? s.label}</span>
            <span className="text-xs font-normal text-muted-foreground tabular-nums">{fmtInt(s.price)}</span>
          </Button>
        ))}
      </div>
    </Card>
  );
}

function Balance({ w }: { w: WalletView }) {
  return (
    <Card aria-label="餘額">
      <CardHeader>
        <CardTitle>餘額</CardTitle>
      </CardHeader>
      <div className="flex items-baseline justify-between gap-3">
        <p className="flex min-w-0 items-baseline gap-1.5">
          <span className="text-xl font-semibold tabular-nums tracking-[-0.01em]">{fmtInt(w.balance)}</span>
          <span className="truncate text-[13px] text-muted-foreground">{w.currency}</span>
        </p>
        <span className="shrink-0 text-xs text-muted-foreground">今天 +{fmtInt(w.today_earned)}</span>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// spending and earning

/** One line on the stream's screen while she is live; she sees it and may read it out. */
function ScreenMessage({ item, currency }: { item: ShopItem; currency: string }) {
  const api = useApi();
  const { patch, refresh } = usePatchWallet();
  const [text, setText] = useState("");
  const id = useId();
  const count = [...text.trim()].length;
  const over = count > SCREEN_MAX;
  const send = useMutation({
    mutationFn: (t: string) => api.rpc.wallet.screen({ headers: { "idempotency-key": newKey() }, body: { text: t } }),
    onSuccess: (r: SpendResult) => {
      patch((v) => ({ ...v, balance: r.balance }));
      if (r.accepted) setText("");
      say(r);
      void refresh();
    },
    onError: (e) => notify.error(e),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (count > 0 && !over) send.mutate(text.trim());
  };
  return (
    <Card aria-label="直播醒目留言">
      <CardHeader>
        <CardTitle>
          <label htmlFor={id}>直播醒目留言</label>
        </CardTitle>
      </CardHeader>
      <form className="grid max-w-[28rem] content-start gap-2" onSubmit={submit}>
        <Input id={id} value={text} onChange={(e) => setText(e.target.value)} placeholder="她直播時才送得出去" />
        <div className="flex items-center justify-between gap-3">
          <span className={cn("text-xs tabular-nums", over ? "text-primary" : "text-muted-foreground")} aria-live="polite">
            {count}/{SCREEN_MAX}
          </span>
          <Button
            type="submit"
            variant="secondary"
            busy={send.isPending}
            disabled={count === 0 || over || !item.available}
            title={item.available ? undefined : (item.why ?? undefined)}
          >
            送上螢幕 · {priceText(item.price, currency)}
          </Button>
        </div>
        {!item.available && item.why && <p className="text-xs text-muted-foreground">{item.why}</p>}
      </form>
    </Card>
  );
}

/** A frame on the list: one the shop sells, or a one-of-a-kind one won at the weekly auction there was (never sold). */
interface FrameOffer {
  fid: string;
  label: string;
  /** `null`: not for sale. */
  price: number | null;
  available: boolean;
  why: string | null;
}

const shopFrame = (item: ShopItem): FrameOffer => {
  const fid = item.id.replace(/^frame:/, "");
  return { fid, label: FRAME_LABEL[fid] ?? item.label, price: item.price, available: item.available, why: item.why ?? null };
};

const wonFrame = (fid: string): FrameOffer => ({ fid, label: frameName(fid) ?? fid, price: null, available: false, why: null });

function FrameRow({ item, w }: { item: FrameOffer; w: WalletView }) {
  const api = useApi();
  const { patch, refresh } = usePatchWallet();
  const [asking, setAsking] = useState(false);
  const { fid, label } = item;
  const owned = w.frames.owned.includes(fid);
  const selected = w.frames.selected === fid;
  const run = useMutation({
    mutationFn: (req: { buy?: string; select?: string | null }) => api.rpc.wallet.frame({ headers: { "idempotency-key": newKey() }, body: req }),
    onSuccess: (r) => {
      patch((v) => ({ ...v, balance: r.balance, frames: { owned: r.owned, selected: r.selected } }));
      setAsking(false);
      void refresh();
    },
    onError: (e) => {
      notify.error(e);
      void refresh();
    },
  });
  return (
    <li className="grid gap-0.5 py-(--row-y)">
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className="h-5 w-3.5 shrink-0 rounded-[3px] border-2"
          style={{ borderColor: FRAME_SWATCH[fid] ?? "#ffffff66" }}
        />
        <span className="min-w-0 flex-1 text-sm">{label}</span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {selected ? "使用中" : owned ? "已擁有" : item.price === null ? "" : priceText(item.price, w.currency)}
        </span>
        {owned ? (
          <Button
            size="sm"
            variant="outline"
            aria-label={`${selected ? "卸下" : "使用"} ${label}`}
            busy={run.isPending}
            onClick={() => run.mutate({ select: selected ? null : fid })}
          >
            {selected ? "卸下" : "使用"}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            aria-label={`購買 ${label}`}
            disabled={!item.available}
            onClick={() => setAsking(true)}
          >
            購買
          </Button>
        )}
      </div>
      {!owned && !item.available && item.why && <p className="text-xs text-muted-foreground">{item.why}</p>}
      <ConfirmDialog
        open={asking}
        title={`購買「${label}」框`}
        confirmLabel="購買"
        busy={run.isPending}
        onConfirm={() => run.mutate({ buy: fid })}
        onClose={() => setAsking(false)}
      >
        <p>
          {priceText(item.price ?? 0, w.currency)},之後抽的卡會用這個框。
        </p>
      </ConfirmDialog>
    </li>
  );
}

function Frames({ w }: { w: WalletView }) {
  const frames = [
    ...w.shop.filter((s) => s.kind === "frame").map(shopFrame),
    // A won one-of-a-kind frame is theirs alone and never in the shop: listed after the shop's.
    ...w.frames.owned.filter(isUniqueFrame).map(wonFrame),
  ];
  if (frames.length === 0) return null;
  return (
    <Card aria-label="卡框">
      <CardHeader>
        <CardTitle>卡框</CardTitle>
      </CardHeader>
      <ul className="divide-y divide-line-soft">
        {frames.map((f) => (
          <FrameRow key={f.fid} item={f} w={w} />
        ))}
      </ul>
    </Card>
  );
}

function Earn({ w }: { w: WalletView }) {
  return (
    <Card aria-label="怎麼賺">
      <CardHeader>
        <CardTitle>怎麼賺</CardTitle>
      </CardHeader>
      {w.earn.length === 0 ? (
        <EmptyLine>今天沒有可以賺的</EmptyLine>
      ) : (
        <ul className="divide-y divide-line-soft">
          {w.earn.map((e) => (
            <li key={e.reason} className="flex items-baseline gap-3 py-(--row-y)">
              <span className="min-w-0 flex-1 text-sm">{e.label}</span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">+{fmtInt(e.amount)}</span>
              <span className="w-14 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                {fmtInt(e.earned_today)} / {fmtInt(e.cap)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Recent({ w }: { w: WalletView }) {
  return (
    <Card aria-label="最近">
      <CardHeader>
        <CardTitle>最近</CardTitle>
      </CardHeader>
      {w.recent.length === 0 ? (
        <EmptyLine>還沒有紀錄</EmptyLine>
      ) : (
        <ul className="divide-y divide-line-soft">
          {w.recent.map((l, i) => (
            <li key={`${l.ts}-${i}`} className="flex items-baseline gap-3 py-(--row-y)">
              <span className="min-w-0 flex-1 truncate text-sm">{l.label}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{fmtRelative(l.ts)}</span>
              <span className="w-12 shrink-0 text-right text-sm tabular-nums">
                {l.delta > 0 ? "+" : l.delta < 0 ? "−" : ""}
                {fmtInt(Math.abs(l.delta))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/**
 * A block that is only for someone who can earn: nothing at all for anyone else, or on a Core
 * without a wallet. While the wallet is on its way it holds the block's place with its title, so
 * the tab does not jump when it comes. `stranger`: the one line for someone she does not know,
 * given by the first such block of a tab so the tab says why it is empty.
 */
export function WalletGate({
  label,
  stranger = false,
  children,
}: {
  label: string;
  stranger?: boolean;
  children: (w: WalletView) => React.ReactNode;
}) {
  const wallet = useWallet();
  if (wallet.isPending) {
    // Unnamed on purpose: the named block is the one that comes, not its stand-in.
    return (
      <Card aria-busy="true">
        <CardHeader>
          <CardTitle>{label}</CardTitle>
        </CardHeader>
        <SkeletonRows count={3} />
      </Card>
    );
  }
  const w = wallet.data;
  if (w && !w.can_earn && stranger) return <EmptyLine>{STRANGER_LINE}</EmptyLine>;
  if (!w?.can_earn) return null;
  return <>{children(w)}</>;
}

/** 餵她: her three foods and how hungry she is. */
export function FeedSection() {
  return <WalletGate label="餵她">{(w) => <Feed w={w} />}</WalletGate>;
}

/** 餘額: what they have, and what today brought. */
export function BalanceSection() {
  return (
    <WalletGate label="餘額" stranger>
      {(w) => <Balance w={w} />}
    </WalletGate>
  );
}

/** 卡框: the card frames for sale and the ones they own. */
export function FramesSection() {
  return <WalletGate label="卡框">{(w) => <Frames w={w} />}</WalletGate>;
}

/** 直播醒目留言: a line on her screen. */
export function ScreenSection() {
  return (
    <WalletGate label="直播醒目留言">
      {(w) => {
        const item = w.shop.find((s) => s.id === "screen_message");
        return item ? <ScreenMessage item={item} currency={w.currency} /> : null;
      }}
    </WalletGate>
  );
}

/** 怎麼賺: today's ways to earn and how far each is. */
export function EarnSection() {
  return <WalletGate label="怎麼賺">{(w) => <Earn w={w} />}</WalletGate>;
}

/** 最近: what came in and went out. */
export function RecentSection() {
  return <WalletGate label="最近">{(w) => <Recent w={w} />}</WalletGate>;
}

/** 贊助排行榜, for someone who can earn. */
export function BoardSection() {
  return <WalletGate label="贊助排行榜">{() => <Board />}</WalletGate>;
}

/** 她的懸賞, for someone who can earn. */
export function BountiesSection() {
  return <WalletGate label="她的懸賞">{() => <Bounties />}</WalletGate>;
}
