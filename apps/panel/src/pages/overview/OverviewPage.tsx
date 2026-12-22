import { Link, type LinkProps } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import type { CostReport, ModuleInfo, ModuleStateKind } from "@miyoria/contracts/api";
import { useCost, useExtensions, useMcpServers, useModules, useSelf } from "@/app/queries";
import { useWaiting, useWaitingActions } from "@/app/waiting";
import { ChartBlock, type Part, SegmentBar } from "@/components/charts/charts";
import { ConsciousnessBlock } from "@/components/consciousness";
import { NowStrip, useHerNow } from "@/components/live-state";
import { Page, PageHeader } from "@/components/page";
import { Dot, STATE_LABEL, type Tone } from "@/components/status";
import {
  ActivityBlock,
  LatencyBlock,
  RangeToggle,
  SpendBlock,
  StateFacets,
  ThoughtsBlock,
  TokensBlock,
  useRange,
  useTrend,
} from "@/components/trends";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { useRailBelow } from "@/hooks/use-mobile";
import { fmtUsd } from "@/lib/format";
import { SayCard } from "@/pages/live/SayCard";
import { VoiceCard } from "@/pages/live/VoiceCard";
import { RulesRail } from "@/pages/rules/RulesRail";

interface Item {
  key: string;
  tone: Tone;
  title: string;
  detail?: string | null;
  /** Where it is answered or looked into. */
  to: Pick<LinkProps, "to" | "params" | "search">;
}

function budgetItem(cost: CostReport): Item | null {
  if (cost.state === "ok") return null;
  const limit = cost.daily_usd !== null ? ` / ${fmtUsd(cost.daily_usd)}` : "";
  return {
    key: "budget",
    tone: cost.state === "exhausted" ? "danger" : "warning",
    title: cost.state === "exhausted" ? "LLM 預算用盡" : "LLM 預算已降級",
    detail: `${fmtUsd(cost.today.total_usd)}${limit}`,
    to: { to: "/llm", search: { tab: "prices" } },
  };
}

/** What waits for the owner's yes, then what is wrong. */
function useItems(): Item[] {
  const waiting = useWaiting();
  const actions = useWaitingActions(waiting.actions);
  const modules = useModules();
  const cost = useCost();
  const mcp = useMcpServers();
  const extensions = useExtensions();

  const items: Item[] = [];
  if (waiting.actions > 0) {
    items.push({ key: "actions", tone: "brand", title: `${waiting.actions} 件動作等你允許`, detail: actions.join("、"), to: { to: "/inner", search: { tab: "thoughts" } } });
  }
  if (waiting.reports.length > 0) {
    items.push({ key: "reports", tone: "brand", title: `${waiting.reports.length} 份回報等你允許`, detail: waiting.reports.join("、"), to: { to: "/reports" } });
  }
  if (waiting.hosts.length > 0) {
    items.push({ key: "hosts", tone: "brand", title: `${waiting.hosts.length} 台電腦等你允許`, detail: waiting.hosts.join("、"), to: { to: "/machines" } });
  }
  if (waiting.pictures.length > 0) {
    items.push({ key: "pictures", tone: "brand", title: `${waiting.pictures.length} 張圖等你看`, detail: waiting.pictures.join("、"), to: { to: "/pictures" } });
  }
  const budget = cost.data ? budgetItem(cost.data) : null;
  if (budget) items.push(budget);
  for (const m of modules.data ?? []) {
    const bad = m.state === "failed" || m.state === "degraded" || (m.enabled && m.state === "stopped");
    if (bad) {
      items.push({ key: `m:${m.id}`, tone: m.state === "failed" ? "danger" : "warning", title: `${m.name} ${STATE_LABEL[m.state]}`, detail: m.reason, to: { to: "/system/$id", params: { id: m.id } } });
    }
  }
  for (const s of mcp.data ?? []) {
    if (s.state === "failed") items.push({ key: `mcp:${s.name}`, tone: "danger", title: `MCP ${s.name} 連線失敗`, detail: s.error, to: { to: "/system", search: { tab: "mcp", q: s.name } } });
  }
  for (const x of extensions.data ?? []) {
    if (x.state === "failed" || x.state === "degraded") {
      items.push({ key: `ext:${x.id}`, tone: x.state === "failed" ? "danger" : "warning", title: `${x.name} ${STATE_LABEL[x.state]}`, detail: x.reason, to: { to: "/system", search: { tab: "extensions", q: x.id } } });
    }
  }
  return items;
}

/** 等你處理: each line opens the exact place. Nothing at all when nothing waits. */
function Todo() {
  const items = useItems();
  if (items.length === 0) return null;
  return (
    <Card aria-label="等你處理">
      <CardHeader>
        <CardTitle>等你處理</CardTitle>
      </CardHeader>
      <ul className="divide-y divide-line-soft">
        {items.map((i) => (
          <li key={i.key}>
            <Link
              {...i.to}
              className="-mx-2 flex min-h-11 items-center gap-2.5 rounded-md px-2 py-(--row-y) outline-none transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Dot tone={i.tone} />
              <span className="grid min-w-0 flex-1 text-[13px]">
                <span className="font-medium">{i.title}</span>
                {i.detail && (
                  <span className="truncate text-xs text-muted-foreground" title={i.detail}>
                    {i.detail}
                  </span>
                )}
              </span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const STATE_COLOR: Record<ModuleStateKind, string> = {
  running: "var(--chart-2)",
  degraded: "var(--chart-4)",
  starting: "var(--chart-3)",
  stopping: "var(--chart-3)",
  failed: "var(--chart-1)",
  stopped: "var(--chart-quiet)",
  disabled: "var(--chart-faint)",
};

const STATE_ORDER: ModuleStateKind[] = ["running", "starting", "stopping", "degraded", "failed", "stopped", "disabled"];

function ModulesBlock() {
  const modules = useModules();
  const list: ModuleInfo[] = modules.data ?? [];
  const enabled = list.filter((m) => m.enabled);
  const running = enabled.filter((m) => m.state === "running").length;
  const parts: Part[] = STATE_ORDER.map((s) => ({
    key: s,
    label: STATE_LABEL[s],
    value: list.filter((m) => m.state === s).length,
    color: STATE_COLOR[s],
  })).filter((p) => p.value > 0);
  const restarts = list.filter((m) => m.recent_restarts > 0).sort((a, b) => b.recent_restarts - a.recent_restarts);
  return (
    <ChartBlock
      title="子系統"
      value={modules.isSuccess ? running : "—"}
      unit={modules.isSuccess ? `/ ${enabled.length} 執行中` : undefined}
      action={
        <Link to="/system" search={{ tab: "modules" }} className="text-[13px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          全部
        </Link>
      }
    >
      {modules.isPending ? (
        <Skeleton className="h-16 w-full" />
      ) : (
        <div className="grid gap-4">
          <SegmentBar parts={parts} label="子系統狀態" />
          {restarts.length > 0 && (
            <ul className="grid gap-2 border-t pt-3 text-[13px]" aria-label="最近重啟">
              {restarts.slice(0, 4).map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3">
                  <span className="truncate">{m.name}</span>
                  <span className="text-muted-foreground tabular-nums">重啟 {m.recent_restarts} 次</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </ChartBlock>
  );
}

/** The one opening on the picture: what she is doing, and her live state. */
function Opening() {
  const now = useHerNow();
  return (
    <div className="opening relative flex min-h-44 flex-col justify-end gap-1.5 border-b px-4 pb-4 [text-shadow:0_1px_2px_rgba(0,0,0,0.7)] sm:px-7 md:-mt-15 md:min-h-58">
      <p className="relative text-2xl leading-tight font-semibold tracking-[-0.02em]">
        {now.label}
        {now.detail && ` · ${now.detail}`}
      </p>
      <div className="relative">
        <NowStrip />
      </div>
    </div>
  );
}

export function OverviewPage() {
  const [range, setRange] = useRange();
  const trend = useTrend(range);
  const self = useSelf();
  // Without the rail beside the page, what the owner does comes before the charts.
  const below = useRailBelow();
  const act = (
    <>
      <VoiceCard />
      <SayCard />
    </>
  );
  return (
    <>
      <Opening />
      <Page
        rail={
          <>
            <RulesRail />
            {!below && act}
            <SpendBlock />
            <ModulesBlock />
          </>
        }
      >
        <PageHeader title="總覽" />
        <Todo />
        {below && act}
        <ConsciousnessBlock />
        <div className="-mb-5 flex min-h-[26px] items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold tracking-[-0.01em]">趨勢</h2>
          <RangeToggle range={range} onChange={setRange} />
        </div>
        <div className="grid gap-(--stage-gap) lg:grid-cols-2">
          <ActivityBlock trend={trend} />
          <ThoughtsBlock range={range} />
        </div>
        <StateFacets trend={trend} live={self.data} />
        <div className="grid gap-(--stage-gap) lg:grid-cols-2">
          <TokensBlock trend={trend} />
          <LatencyBlock trend={trend} />
        </div>
      </Page>
    </>
  );
}
