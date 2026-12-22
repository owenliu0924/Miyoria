// 她發給你的卡 on the member page: the cards she gave them herself (a new tier, an anniversary, the old
// daily ones) and the dex, as tabs in one block. They are not sold; the pictures to draw are 抽卡.
// A Core without the cards routes shows one line; the cards module stopped shows another.

import type { UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import { isApiError } from "@/api/http";
import { EmptyLine, ErrorLine, SkeletonRows } from "@/components/query-state";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { readStorage, writeStorage } from "@/lib/storage";
import { WORLD } from "@/lib/world";
import { useWallet } from "../spend";
import { useCatalogue, useDex, useMyCards } from "./data";
import { Dex } from "./Dex";
import { MyCards } from "./MyCards";

type Tab = "mine" | "dex";
const TABS: readonly Tab[] = ["mine", "dex"];
const TAB_KEY = "miyoria.member.cards-tab";

/** Loading, the error with a retry, or the data: the states every tab goes through. */
function Loaded<T>({ query, rows = 4, children }: { query: UseQueryResult<T>; rows?: number; children: (data: T) => React.ReactNode }) {
  if (query.isPending) return <SkeletonRows count={rows} />;
  if (query.isError) return <ErrorLine error={query.error} onRetry={() => void query.refetch()} />;
  return <>{children(query.data)}</>;
}

function DexTab() {
  const dex = useDex();
  const catalogue = useCatalogue();
  // The parts they do not have come from the catalogue; without it the dex still shows theirs.
  if (dex.isPending || (catalogue.isPending && !catalogue.isError)) return <SkeletonRows count={6} />;
  return <Loaded query={dex}>{(d) => <Dex dex={d} catalogue={catalogue.data} />}</Loaded>;
}

export function CardsArea() {
  const mine = useMyCards();
  const currency = useWallet().data?.currency ?? WORLD.currency;
  const [tab, setTab] = useState<Tab>(() => {
    const saved = readStorage(TAB_KEY);
    return TABS.includes(saved as Tab) ? (saved as Tab) : "mine";
  });
  const pick = (v: string) => {
    if (!TABS.includes(v as Tab)) return;
    setTab(v as Tab);
    writeStorage(TAB_KEY, v);
  };
  const off = mine.isError && isApiError(mine.error) ? mine.error.kind : null;
  const count = mine.data?.cards.length;
  return (
    <Card aria-label="她發給你的卡">
      <CardHeader>
        <CardTitle>她發給你的卡</CardTitle>
      </CardHeader>
      {off === "not_provided" ? (
        <EmptyLine>這個 Core 還沒有這種卡</EmptyLine>
      ) : off === "unavailable" ? (
        <EmptyLine>卡片現在沒有開</EmptyLine>
      ) : (
        <Tabs value={tab} onValueChange={pick} className="gap-4">
          <TabsList variant="inline" aria-label="她發給你的卡">
            <TabsTrigger value="mine">
              我的卡
              {count !== undefined && <span className="font-mono text-xs text-muted-foreground tabular-nums">{count}</span>}
            </TabsTrigger>
            <TabsTrigger value="dex">圖鑑</TabsTrigger>
          </TabsList>
          <TabsContent value="mine">
            <Loaded query={mine} rows={3}>
              {(m) => <MyCards view={m} currency={currency} />}
            </Loaded>
          </TabsContent>
          <TabsContent value="dex">
            <DexTab />
          </TabsContent>
        </Tabs>
      )}
    </Card>
  );
}
