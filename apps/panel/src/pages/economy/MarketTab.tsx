// 經濟 / 市集: the weekly market as the owner sees it (docs/archive/design/v5-play.md §11.4). The lottery weeks
// drawn (`GET /api/market/history`), then drawing this week's now. That needs `admin.economy.adjust`;
// the session does not say which nodes it holds, so a `403` is what tells, and the button then says
// why.

import { useState } from "react";
import type { MarketHistory } from "@miyoria/contracts/api";
import { isApiError } from "@/api/http";
import { useMarketHistory, useSettleMarket } from "@/app/queries";
import { useAdminSpace } from "@/app/space";
import { ConfirmDialog } from "@/components/confirm";
import { ModuleQuery } from "@/components/module-query";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDateTime, fmtInt } from "@/lib/format";
import { notify } from "@/lib/notify";
import { WEEK_STATE } from "@/pages/public/market-labels";

const MODULE = "市集(market 模組)";
const DENIED = "你的帳號沒有市集的權限(需要 admin.economy.adjust)";

const isDenied = (e: unknown) => isApiError(e) && e.status === 403;

function Weeks({ weeks }: { weeks: MarketHistory["weeks"] }) {
  return (
    <Table aria-label="樂透紀錄">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-24 md:w-36">開獎</TableHead>
          <TableHead className="text-right md:w-28">賣出</TableHead>
          <TableHead className="text-right md:w-20">獎池</TableHead>
          <TableHead className="hidden w-20 text-right md:table-cell">獎金</TableHead>
          <TableHead className="hidden w-20 text-right md:table-cell">燒掉</TableHead>
          <TableHead className="min-w-[5rem]">中獎</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {weeks.map((w) => (
          <TableRow key={w.week}>
            <TableCell className="text-[13px] whitespace-normal text-muted-foreground tabular-nums md:whitespace-nowrap">
              {w.drawn_at ? fmtDateTime(w.drawn_at) : "—"}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {fmtInt(w.tickets)} 張 · {fmtInt(w.buyers)} 人
            </TableCell>
            <TableCell className="text-right tabular-nums">{fmtInt(w.pot)}</TableCell>
            <TableCell className="hidden text-right tabular-nums md:table-cell">{fmtInt(w.prize)}</TableCell>
            <TableCell className="hidden text-right text-muted-foreground tabular-nums md:table-cell">{fmtInt(w.burned)}</TableCell>
            <TableCell className="whitespace-normal break-words">
              {w.state === "refunded" || w.winner === null ? <span className="text-muted-foreground">{WEEK_STATE[w.state]}</span> : w.winner}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function DrawNow() {
  const settle = useSettleMarket(useAdminSpace().space);
  const [open, setOpen] = useState(false);
  const [denied, setDenied] = useState(false);
  const run = () => {
    settle.mutate(undefined, {
      onSuccess: () => {
        notify.ok("樂透開過獎了");
        setOpen(false);
      },
      onError: (err) => {
        if (isDenied(err)) {
          setDenied(true);
          setOpen(false);
        }
        notify.error(err);
      },
    });
  };
  return (
    <Card aria-label="現在結算">
      <CardHeader>
        <CardTitle>現在結算</CardTitle>
      </CardHeader>
      {denied && (
        <p role="status" className="text-[13px] text-muted-foreground">
          {DENIED}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" writes disabled={denied} title={denied ? DENIED : undefined} onClick={() => setOpen(true)}>
          樂透現在開獎
        </Button>
      </div>
      <ConfirmDialog open={open} title="現在開這一週的樂透" confirmLabel="開獎" busy={settle.isPending} onConfirm={run} onClose={() => setOpen(false)}>
        <p>人數夠就馬上抽出中獎的人並發獎金;不夠就每一筆全額退回。</p>
      </ConfirmDialog>
    </Card>
  );
}

/** The lottery's history first, then drawing this week's now. */
export function MarketTab() {
  const q = useMarketHistory(useAdminSpace().space);
  return (
    <div className="grid gap-(--stage-gap)">
      <Card aria-label="樂透紀錄">
        <CardHeader>
          <CardTitle>樂透紀錄</CardTitle>
        </CardHeader>
        <ModuleQuery query={q} module={MODULE} isEmpty={(d) => d.weeks.length === 0} empty="還沒有開過獎">
          {(d) => <Weeks weeks={d.weeks} />}
        </ModuleQuery>
      </Card>
      {!q.isError && <DrawNow />}
    </div>
  );
}
