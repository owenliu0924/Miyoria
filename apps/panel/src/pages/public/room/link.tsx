// Whether her room is open to this member (docs/archive/design/her-room.md §7.4): `GET /api/member/room`
// answering `open: true`. A Core without the room (404) or a room closed to them says no, and the
// links to it stay away. Apart from the page so nothing that links to it loads it.

import { useQuery } from "@tanstack/react-query";
import { isApiError, isNotProvided } from "@/api/http";
import { useApi } from "@/app/connection";

export const ROOM_OPEN = ["member", "room", "open"] as const;

export function useRoomOpen(enabled = true): boolean {
  const api = useApi();
  const state = useQuery({
    queryKey: ROOM_OPEN,
    queryFn: ({ signal }) => api.rpc.room.state(undefined, { signal }),
    // A Core without the room, or a refusal, will not change on a retry.
    retry: (n, e) => !isNotProvided(e) && !(isApiError(e) && e.status < 500) && n < 2,
    staleTime: 60_000,
    enabled,
  });
  return state.data?.open === true;
}
