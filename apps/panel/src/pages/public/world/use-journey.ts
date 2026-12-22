// The journey from the Core: the public view for anyone, the member's own (which things they gave) on
// the page. A Core without it answers 404 or 503, and every way in stays away.

import { type Query, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { Journey } from "@miyoria/contracts/api";
import { isApiError } from "@/api/http";
import { useApi } from "@/app/connection";
import { askAgainIn } from "./journey";

const VIEW = ["public", "journey"] as const;
const MINE = ["member", "journey"] as const;

const again = (q: Query<any, any, any, any>) => (q.state.error ? 5 * 60_000 : askAgainIn(q.state.data as Journey | undefined, Date.now()));
/** An older Core, the journey turned off or a refusal will not change on a retry. */
const retry = (n: number, e: unknown) => !isApiError(e) && n < 2;

export function useJourney(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: VIEW,
    queryFn: ({ signal }) => api.rpc.journeyPublic.view(undefined, { signal }),
    refetchInterval: again,
    retry,
    enabled,
  });
}

export function useMemberJourney(enabled: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: MINE,
    queryFn: ({ signal }) => api.rpc.journey.mine(undefined, { signal }),
    refetchInterval: again,
    retry,
    enabled,
  });
}

/** The time, a few times a minute: her distance moves while she walks. */
export function useNow(everyMs = 5_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}
