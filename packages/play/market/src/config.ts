// `[modules.market]` (docs/archive/design/v5-play.md §4.5, §11.1, §11.4): the song priority ticket and
// the weekly lottery. Every field has a default (the owner's numbers of 2026-11-17); the lottery's
// notices need a channel (`lottery_channel`). Weekdays count from Sunday (0) to Saturday (6), in
// her local time.
//
// Per Space (phase 6, `scope: "space"`): the switch, the channel, the day, the time and the time
// zone may differ per server; the prices and limits are the cluster's. A server other than the
// primary runs a lottery only with a channel of its own there (a channel set for the whole cluster
// is the server's it is in), so a server nobody set up runs nothing.

import { setting, settingGroups } from "@miyoria/runtime/kernel";
import { z } from "zod";

const clock = () =>
  z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:MM, 24-hour")
    .default("20:00");
const weekday = (d: number) => z.number().int().min(0).max(6).default(d);
/** A Discord channel id (empty: none). */
const channel = () =>
  z
    .string()
    .regex(/^(\d{5,30})?$/, "a channel id")
    .default("");

/**
 * ```toml
 * [modules.market]
 * lottery_channel = "123456789012345678"
 * ```
 */
export const MarketConfigSchema = z
  .object({
    /**
     * The server's local time zone as a UTC offset: what a day and a week of its
     * lottery are. The song priority ticket's day is the cluster's, the same for everyone.
     */
    utc_offset_minutes: z
      .number()
      .int()
      .min(-720)
      .max(840)
      .default(8 * 60)
      .meta(
        setting({
          kind: "number",
          scope: "space",
          label: "時區(和 UTC 差幾分鐘)",
          help: "這個伺服器的樂透用哪個時區的日子;台灣是 480",
          group: "lottery",
        }),
      ),

    // ---- the song priority ticket (點歌優先券) ----
    /** Coins per ticket. */
    song_priority: z
      .number()
      .int()
      .positive()
      .default(40)
      .meta(setting({ kind: "coins", label: "一張的價格", group: "song" })),
    /** Tickets one person may use per local day; 0: not on sale. */
    song_priority_per_day: z
      .number()
      .int()
      .nonnegative()
      .default(2)
      .meta(setting({ kind: "number", label: "每人每天幾張", help: "0 是不賣", group: "song" })),

    // ---- the weekly lottery (每週樂透) ----
    /** Off: no tickets are sold, and the open week is refunded. */
    lottery: z
      .boolean()
      .default(true)
      .meta(
        setting({
          kind: "switch",
          label: "樂透開關",
          help: "關掉時不再賣票,這週已賣的會退回",
          scope: "space",
          group: "lottery",
        }),
      ),
    /** Where the week's notice and the draw go; empty: nothing is announced. */
    lottery_channel: channel().meta(
      setting({
        kind: "channel",
        room: "text",
        ref: "id",
        scope: "space",
        label: "樂透頻道",
        help: "每週公告和開獎發在這個頻道;沒設就不公告",
        group: "lottery",
      }),
    ),
    /** Coins per ticket. */
    lottery_price: z
      .number()
      .int()
      .positive()
      .default(10)
      .meta(setting({ kind: "coins", label: "一張的價格", group: "lottery" })),
    /** Tickets one person may buy per week. */
    lottery_per_week: z
      .number()
      .int()
      .positive()
      .default(20)
      .meta(setting({ kind: "number", label: "每人每週幾張", group: "lottery" })),
    /** The prize's share of the week's sales; the rest is burned. */
    lottery_prize_share: z.number().min(0).max(1).default(0.7),
    /** The day and time of the draw (default Sunday 20:00). */
    lottery_weekday: weekday(0).meta(
      setting({ kind: "weekday", scope: "space", label: "星期幾開獎", group: "lottery" }),
    ),
    lottery_time: clock().meta(
      setting({ kind: "time", scope: "space", label: "幾點開獎", group: "lottery" }),
    ),
    /** Fewer different buyers than this: no draw, every ticket refunded. */
    lottery_min_buyers: z
      .number()
      .int()
      .min(1)
      .default(3)
      .meta(
        setting({
          kind: "number",
          label: "最少幾人",
          help: "買的人比這少就不開獎,全部退回",
          group: "lottery",
        }),
      ),
  })
  .meta(
    settingGroups([
      { id: "lottery", label: "每週樂透" },
      { id: "song", label: "點歌優先券" },
    ]),
  );

export type MarketConfig = z.output<typeof MarketConfigSchema>;

/** The defaults, optionally overridden. */
export function marketConfig(overrides: Partial<MarketConfig> = {}): MarketConfig {
  return { ...MarketConfigSchema.parse({}), ...overrides };
}
