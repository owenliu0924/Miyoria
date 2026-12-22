// The member area's tabs: which sections each one holds, in what layout, and the address of each
// (`/me`, `/me/wallet`, …). Kept apart from the components so the routing and the "every section
// has exactly one tab" rule can be read and tested without rendering anything.
//
// A tab is a real address: links, back and forward and a reload keep it. `/me` (and `/` for a
// member, the page they land on after logging in) is the overview; `/me?github=…` (the way back
// from linking GitHub) lands there too. A deeper address (`/me/cards/gallery`) belongs to its tab,
// which reads the rest itself. An address under `/me/` that is no tab goes to the overview; so does
// `/me/play`, the tab that held her bounties (there now) and the lottery (with the coins).

import { WORLD } from "@/lib/world";

/** Every block of the member area. Each one is placed in exactly one tab below. */
export type SectionKey =
  | "profile"
  | "checkin"
  | "feed"
  | "quests"
  | "bounties"
  | "now"
  | "activity"
  | "herDays"
  | "memories"
  | "live"
  | "screen"
  | "giftForm"
  | "requestSong"
  | "yourSongs"
  | "songs"
  | "giftsReceived"
  | "madeForMe"
  | "balance"
  | "earn"
  | "recent"
  | "transfer"
  | "lottery"
  | "board"
  | "card"
  | "frames"
  | "album";

/**
 * One column of a row: its blocks top to bottom, and the classes it needs from `lg` (`span`: it
 * runs down beside two cells of the other column).
 */
export type Col = SectionKey[] | { keys: SectionKey[]; span: true };

/**
 * One row of a tab: a block across the whole width, or columns of blocks side by side from `lg`
 * (`template`, default two equal columns; more columns than the template has wrap into the next
 * line of the grid). On a phone the columns stack in their order.
 */
export type Row = { full: SectionKey } | { cols: Col[]; template?: string };

/** The blocks of one column. */
export const colSections = (col: Col): SectionKey[] => (Array.isArray(col) ? col : col.keys);

export const MEMBER_TAB_IDS = ["overview", "cards", "gifts", "wallet"] as const;
export type MemberTab = (typeof MEMBER_TAB_IDS)[number];

export interface MemberTabDef {
  id: MemberTab;
  label: string;
  rows: Row[];
  /** Something here is about one of their servers: the server choice sits at the top of the tab. */
  perServer: boolean;
  /** The one line when nothing in the tab has anything to show. */
  empty: string;
}

/** The overview's right column; what the tall column leaves over goes under the last row. */
const SIDE = "lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_1fr]";

export const MEMBER_TABS: readonly MemberTabDef[] = [
  {
    id: "overview",
    label: "今天",
    perServer: true,
    empty: "這裡還沒有東西",
    rows: [
      // On a phone: who they are to her, what there is to do today, then what she is doing and the
      // charts. From `lg` the check-in, feeding her and the quests run down the right.
      {
        cols: [["profile"], { keys: ["checkin", "feed", "quests"], span: true }, ["bounties", "now", "activity", "herDays", "memories"]],
        template: SIDE,
      },
    ],
  },
  {
    id: "cards",
    label: "卡片",
    perServer: false,
    empty: "這個 Core 還沒有卡片",
    // The card keeps the width it had in the old rail; the frames and the album take the rest.
    rows: [{ cols: [["card"], ["frames", "album"]], template: "lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]" }],
  },
  {
    id: "gifts",
    label: "和她玩",
    perServer: true,
    empty: "這裡還沒有東西",
    rows: [
      { full: "live" },
      { cols: [["screen", "giftForm", "giftsReceived"], ["requestSong", "yourSongs", "songs"]] },
      { full: "madeForMe" },
    ],
  },
  {
    id: "wallet",
    label: WORLD.currency,
    perServer: true,
    empty: "這個 Core 還沒有錢包",
    rows: [{ cols: [["balance", "earn", "recent"], ["transfer"]] }, { cols: [["lottery"], ["board"]] }],
  },
];

/** The sections of one row, in their order. */
export function rowSections(row: Row): SectionKey[] {
  return "full" in row ? [row.full] : row.cols.flatMap(colSections);
}

/** The sections of a tab, in their order (on a phone, top to bottom). */
export function tabSections(tab: MemberTabDef): SectionKey[] {
  return tab.rows.flatMap(rowSections);
}

export const OWN_PATH = "/me";

/** The address of a tab. */
export function memberTabPath(tab: MemberTab): string {
  return tab === "overview" ? OWN_PATH : `${OWN_PATH}/${tab}`;
}

/**
 * The tab `path` (path and query) shows. `null`: an address under `/me/` that is no tab, which
 * goes to the overview. An address deeper under a tab is that tab's. Any other address a member is
 * on (`/`) is the overview.
 */
export function memberTabIn(path: string): MemberTab | null {
  const bare = (path.split(/[?#]/)[0] ?? "").replace(/\/+$/, "");
  if (bare !== OWN_PATH && !bare.startsWith(`${OWN_PATH}/`)) return "overview";
  const first = bare.slice(OWN_PATH.length + 1).split("/")[0] ?? "";
  if (first === "") return "overview";
  const tab = MEMBER_TAB_IDS.find((t) => t === first && t !== "overview");
  return tab ?? null;
}

/** Whether `path` is the member's own page or one of its tabs (`/me`, `/me?…`, `/me/wallet`). */
export function isOwnPath(path: string): boolean {
  const bare = path.split(/[?#]/)[0] ?? "";
  return bare === OWN_PATH || bare.startsWith(`${OWN_PATH}/`);
}

/** A plain left click follows a link in the page; any other (a new tab, a copied link) is the browser's. */
export const plainClick = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
