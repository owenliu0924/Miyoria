// 市集 on the member page (docs/archive/design/v5-play.md §11.4): this week's lottery and the tickets
// they bought. Everything is what `/api/member/market/*` answers; a refusal is the Core's own
// sentence under the button. A Core without the routes leaves the block out, the market module
// stopped is one line, and someone she does not know never gets this far (the wallet says so first).
//
// Each server has its own market (phase 6): someone in several picks which (`SpacePicker`, drawn
// only then), everyone else sees their own server's, so a single-server install looks as it did.

import { type UseQueryResult, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import type { LotteryView, MyTickets } from "@miyoria/contracts/api";
import { describeError, isApiError, isNotProvided } from "@/api/http";
import { useApi } from "@/app/connection";
import { OffLine } from "@/components/module-query";
import { EmptyLine, ErrorLine, SkeletonRows } from "@/components/query-state";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { fmtDateTime, fmtInt, fmtPct, fmtRelative } from "@/lib/format";
import { notify } from "@/lib/notify";
import { WORLD } from "@/lib/world";
import { WEEK_STATE } from "./market-labels";
import { SpacePicker, useMemberSpace } from "./member-space";
import { newKey, priceText, useWallet, WALLET } from "./spend";

const MARKET = ["member", "market"] as const;
const LOTTERY = [...MARKET, "lottery"] as const;
const TICKETS = [...MARKET, "tickets"] as const;
const POLL_MS = 60_000;
const LIST_MAX = 8;

/** An older Core has no such route, and a stopped module stays stopped: asking again will not change either. */
const retry = (n: number, e: Error) => !isNotProvided(e) && !(isApiError(e) && e.kind === "unavailable") && n < 2;
const poll = (q: { state: { error: unknown } }) => (q.state.error ? false : POLL_MS);
/** `?space=` of the server the block is about; left out while unknown (the Core's default then). */
const spaceQuery = (space: string | null) => (space ? { space } : {});

/** This week's lottery of `space`: shared with the song form, which offers the priority ticket while the market answers. */
export function useLottery(space: string | null = null, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: [...LOTTERY, space ?? ""],
    queryFn: ({ signal }) => api.rpc.market.lottery({ query: spaceQuery(space) }, { signal }),
    refetchInterval: poll,
    retry,
    enabled,
  });
}

function useMyTickets(space: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: [...TICKETS, space ?? ""],
    queryFn: ({ signal }) => api.rpc.market.tickets({ query: spaceQuery(space) }, { signal }),
    refetchInterval: poll,
    retry,
  });
}

/** After a purchase: the market's views and the wallet read again. */
function useRefresh() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: MARKET });
    void client.invalidateQueries({ queryKey: WALLET });
  };
}

/** Loading, the error with a retry, or the data. */
function Loaded<T>({ query, rows = 3, children }: { query: UseQueryResult<T>; rows?: number; children: (data: T) => ReactNode }) {
  if (query.isPending) return <SkeletonRows count={rows} />;
  if (query.isError) return <ErrorLine error={query.error} onRetry={() => void query.refetch()} />;
  return <>{children(query.data)}</>;
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="grid min-w-0 content-start gap-3">
      <h3 className="text-[13px] font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

/** Label over value, spaced, no cell walls. */
function Fact({ label, title, children }: { label: string; title?: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate text-sm font-medium tabular-nums" title={title}>
        {children}
      </dd>
    </div>
  );
}

/** The Core's sentence for what it would not do, under the button. */
function Refusal({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p role="alert" className="text-[13px] text-primary">
      {text}
    </p>
  );
}

// ---------------------------------------------------------------------------
// the lottery

function Draw({ last, currency }: { last: NonNullable<LotteryView["last"]>; currency: string }) {
  const when = last.drawn_at ? fmtDateTime(last.drawn_at) : null;
  return (
    <p className="text-[13px] text-muted-foreground">
      上一期{when ? `(${when})` : ""}:
      {last.state === "refunded" || last.winner === null ? (
        "人數不夠沒有開,全額退回"
      ) : (
        <>
          <span className="font-medium text-foreground">{last.winner}</span> 中了 {priceText(last.prize, currency)},共 {fmtInt(last.tickets)} 張、
          {fmtInt(last.buyers)} 人
        </>
      )}
    </p>
  );
}

function Lottery({ query, space }: { query: UseQueryResult<LotteryView>; space: string | null }) {
  const api = useApi();
  const refresh = useRefresh();
  const [refused, setRefused] = useState<string | null>(null);
  const buy = useMutation({
    // One fresh key per press: a retry of the same request is charged once, a second press is a second purchase.
    mutationFn: (count: number) =>
      api.rpc.market.buy({ query: spaceQuery(space), headers: { "idempotency-key": newKey() }, body: { count } }),
    onMutate: () => setRefused(null),
    onSuccess: (r) => {
      notify.ok(`買了 ${fmtInt(r.count)} 張,這一週你有 ${fmtInt(r.mine)} 張`);
      refresh();
    },
    onError: (e) => {
      setRefused(describeError(e));
      refresh();
    },
  });
  return (
    <Part title="這一週的樂透">
      <Loaded query={query}>
        {(l) => {
          if (!l.running) return <EmptyLine>樂透現在沒有開</EmptyLine>;
          const have = l.mine?.tickets ?? 0;
          const left = Math.max(0, l.per_person - have);
          const open = l.state === "open";
          const why = !open ? WEEK_STATE[l.state] : left === 0 ? "這一週你買滿了" : undefined;
          return (
            <div className="grid gap-3">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-3">
                <Fact label="一張">{priceText(l.price, l.currency)}</Fact>
                <Fact label="你的彩券">
                  {fmtInt(have)} / {fmtInt(l.per_person)} 張
                </Fact>
                <Fact label="開獎" title={fmtDateTime(l.draw_at)}>
                  {open ? fmtRelative(l.draw_at) : WEEK_STATE[l.state]}
                </Fact>
                <Fact label="獎池">{priceText(l.pot, l.currency)}</Fact>
                <Fact label={`中獎拿(${fmtPct(l.prize_share)})`}>{priceText(Math.floor(l.pot * l.prize_share), l.currency)}</Fact>
                <Fact label="賣出">
                  {fmtInt(l.tickets)} 張 · {fmtInt(l.buyers)} 人
                </Fact>
              </dl>
              <div className="grid grid-cols-2 gap-2">
                {[1, 5].map((count) => (
                  <Button
                    key={count}
                    variant={count === 1 ? "secondary" : "outline"}
                    busy={buy.isPending && buy.variables === count}
                    disabled={buy.isPending || why !== undefined || left < count}
                    title={why ?? (left < count ? `這一週你還能買 ${left} 張` : undefined)}
                    onClick={() => buy.mutate(count)}
                  >
                    買 {count} 張 · {priceText(l.price * count, l.currency)}
                  </Button>
                ))}
              </div>
              <Refusal text={refused} />
              <p className="text-xs text-muted-foreground">
                開獎時少於 {fmtInt(l.min_buyers)} 個人買就不開,全額退回。開獎前不公開誰買了。
              </p>
              {l.last && <Draw last={l.last} currency={l.currency} />}
            </div>
          );
        }}
      </Loaded>
    </Part>
  );
}

// ---------------------------------------------------------------------------
// what they did

function ticketResult(w: MyTickets["weeks"][number], currency: string): string {
  if (w.state === "drawn") return w.won ? `中了 ${priceText(w.prize, currency)}` : "沒中";
  return WEEK_STATE[w.state] ?? w.state;
}

function TicketsList({ currency, space }: { currency: string; space: string | null }) {
  const tickets = useMyTickets(space);
  return (
    <Part title="你的彩券">
      <Loaded query={tickets} rows={2}>
        {(t) =>
          t.weeks.length === 0 ? (
            <EmptyLine>你還沒有買過彩券</EmptyLine>
          ) : (
            <ul className="divide-y divide-line-soft">
              {t.weeks.slice(0, LIST_MAX).map((w) => (
                <li key={w.week} className="flex items-baseline gap-3 py-(--row-y)">
                  <span className="min-w-0 flex-1 truncate text-sm tabular-nums">{fmtDateTime(w.draw_at)} 開獎</span>
                  <span className="shrink-0 text-sm tabular-nums">{fmtInt(w.tickets)} 張</span>
                  <span className="shrink-0 text-right text-xs text-muted-foreground">{ticketResult(w, currency)}</span>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </Part>
  );
}

/** The weekly market: this week's lottery, then their own tickets. */
export function Market() {
  const wallet = useWallet();
  // Their server's market; the parts below wait until it is known, so nothing is asked twice.
  const own = useMemberSpace();
  const space = own.space;
  const lottery = useLottery(space, !own.loading);
  if (wallet.data && !wallet.data.can_earn) return null;
  if (lottery.isError && isNotProvided(lottery.error)) return null;
  const off = lottery.isError && isApiError(lottery.error) && lottery.error.kind === "unavailable";
  const currency = lottery.data?.currency ?? wallet.data?.currency ?? WORLD.currency;
  return (
    <Card aria-label="市集">
      <CardHeader>
        <CardTitle>市集</CardTitle>
      </CardHeader>
      <SpacePicker value={space} spaces={own.spaces} onChange={own.setSpace} />
      {off ? (
        <OffLine title="市集現在沒有開" onRetry={() => void lottery.refetch()} />
      ) : lottery.isError ? (
        // Anything else that failed fails for both parts alike: one line, not two.
        <ErrorLine error={lottery.error} onRetry={() => void lottery.refetch()} />
      ) : (
        <div className="grid items-start gap-8 lg:grid-cols-2 lg:gap-x-(--stage-gap)">
          <Lottery query={lottery} space={space} />
          <TicketsList currency={currency} space={space} />
        </div>
      )}
    </Card>
  );
}
