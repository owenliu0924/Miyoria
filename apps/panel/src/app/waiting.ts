// What waits for the owner's yes: actions she asked to do, problem reports to open as issues,
// computers asking to join, and pictures she drew for the card pool. 總覽 lists it, and the menu counts it beside the page it is on.

import { useApprovals, useClusterHosts, useMind } from "@/app/queries";
import { usePool } from "@/pages/pictures/data";
import { useReports } from "@/pages/reports/queries";

/** The menu is on every page: the lists behind its counts are asked for this often at most. */
const SLOW_MS = 30_000;

export interface Waiting {
  /** Actions she waits to be allowed to do. */
  actions: number;
  /** Reports nobody has answered yet. */
  reports: string[];
  /** Computers that asked to join. */
  hosts: string[];
  /** Pictures not in the card pool until they are looked at. */
  pictures: string[];
}

/** An older Core, or one with a module off, has nothing of that kind waiting. */
export function useWaiting(): Waiting {
  const mind = useMind();
  const reports = useReports();
  const hosts = useClusterHosts(SLOW_MS);
  const pool = usePool(SLOW_MS);
  return {
    actions: mind.data?.pending_approvals ?? 0,
    reports: (reports.data?.drafts ?? []).filter((d) => d.status === "draft").map((d) => d.title),
    hosts: (hosts.data ?? []).filter((h) => h.status === "pending").map((h) => h.name),
    pictures: (pool.data?.pictures ?? []).filter((p) => p.state === "review").map((p) => p.title),
  };
}

/** What the waiting actions are, in words; asked only while there are some. */
export function useWaitingActions(count: number): string[] {
  return (useApprovals(count > 0).data ?? []).map((a) => a.summary);
}
