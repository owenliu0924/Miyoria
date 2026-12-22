// Where her room lives (docs/archive/design/her-room.md §1), apart from the page so the member area can link
// to it without loading it.

/** The member's room with her. */
export const ROOM_PAGE = "/her";

/** Whether `path` (path and query) is her room. */
export function isRoomPath(path: string): boolean {
  const bare = path.split(/[?#]/)[0] ?? "";
  return bare === ROOM_PAGE || bare === `${ROOM_PAGE}/`;
}

/** The history entry's own note of the page a link to her room was on (`roomBack`). */
export interface RoomState {
  cameFrom?: string;
}

/**
 * Where her room's ← leads: the page they came from, else their own. `state` is the history entry's
 * (a move inside the page), `referrer` the browser's (a page load). Only an address on this site
 * counts, and never her room itself.
 */
export function roomBack(state: unknown, referrer: string, origin: string): string {
  const noted = (state as RoomState | null | undefined)?.cameFrom;
  let from = typeof noted === "string" ? noted : null;
  if (from === null && referrer !== "") {
    try {
      const url = new URL(referrer);
      // `/` after a load is the front page, or their own page by its old address.
      if (url.origin === origin && url.pathname !== "/") from = `${url.pathname}${url.search}`;
    } catch {
      // Not an address: as if there were none.
    }
  }
  if (from === null || !from.startsWith("/") || from.startsWith("//")) return "/me";
  return isRoomPath(from) || from.startsWith("/api/") || from.startsWith("/login") ? "/me" : from;
}
