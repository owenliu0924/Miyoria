// The journey from the Core: the public view for anyone, the member's own (whose gift is theirs, and whether they
// may give one) on the page. A Core without it answers 404 or 503, and every way in stays away.

import { type Query, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { Journey, MemberJourney } from "@miyoria/contracts/api";
import { isApiError } from "@/api/http";
import { useApi } from "@/app/connection";
import { notify } from "@/lib/notify";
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

/** Gives her one thing for the road; the answer is the journey with it in her bag. */
export function useGive() {
  const api = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.rpc.journey.gift({ body: { id } }),
    onSuccess: (j: MemberJourney) => client.setQueryData(MINE, j),
    onError: (e) => {
      notify.error(e);
      void client.invalidateQueries({ queryKey: MINE });
    },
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
