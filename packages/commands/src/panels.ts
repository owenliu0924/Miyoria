// The panels `/me`, `/song` and `/miyo` (`/card` is `card.ts`). `/me` is private, `/song` and
// `/miyo` public (the registry's visibility table can change any of them).
//
// Each page lists controls that run the operations the feature modules registered (`voice join`,
// `queue song request`, `me privacy`, ...), so a feature keeps its own handlers, permission
// nodes and replies. People never type those paths: what has no control here is not reachable
// from Discord, and a test checks that every operation the repository registers has one.

import type { ServiceLookup } from "@miyoria/runtime/kernel";
import { type Character, CharacterKey, DEFAULT_CHARACTER } from "@miyoria/types";
import {
  type FieldAsk,
  type PanelAction,
  type PanelDef,
  type PanelPage,
  registerPanelCommand,
} from "./panel.js";
import type { CommandRegistry } from "./registry.js";
import type { CardBlock, CardButton } from "./reply.js";
import { SITE, siteLinks } from "./site.js";
import { ArgKind, argSpec } from "./spec.js";

/**
 * The three channel tiers (docs/archive/design/v3-architecture.md §14.3). A tier is a shortcut for one
 * of the agent's channel levels; the finer levels (`quiet`, `lively`, `always`) stay in the
 * select below the buttons.
 */
export const CHANNEL_TIERS = [
  { id: "off", mode: "off", label: "關閉" },
  { id: "mention", mode: "mention-only", label: "只回提及" },
  { id: "chatty", mode: "normal", label: "可以聊天" },
] as const;

export type ChannelTier = (typeof CHANNEL_TIERS)[number]["id"];

/** The tier that a channel level belongs to (finer levels count as `chatty`). */
export function tierOf(mode: string): ChannelTier {
  if (mode === "off") return "off";
  if (mode === "mention-only") return "mention";
  return "chatty";
}

const MODE_LABELS = {
  off: "關閉",
  "mention-only": "只回提及",
  quiet: "安靜",
  normal: "一般",
  lively: "活躍",
  always: "每則都回",
  reset: "恢復預設",
} as const;

const ACTIVENESS_LABELS = { low: "低", medium: "普通", high: "高", reset: "恢復預設" } as const;

/** The `範圍` of a level set for the whole server (`@miyoria/agent`). */
const WHOLE_SERVER = { 範圍: "整個伺服器" } as const;

const field = (arg: string, label: string, extra: Partial<FieldAsk> = {}): FieldAsk => ({
  arg,
  label,
  ...extra,
});

const ROLE_FIELD = field("role", "Miyoria 角色", { placeholder: "例如 moderator" });
const SCOPE_FIELD = field("scope", "範圍（可留空）", {
  placeholder: "global / guild / channel",
  required: false,
});

// ---- /miyo --------------------------------------------------------------------------------

function miyoPages(site: string | null): PanelPage[] {
  return [
    {
      id: "home",
      label: "總覽",
      description: "她現在在做什麼",
      alwaysVisible: true,
      refresh: true,
      status: [
        { path: "stream status", label: "直播" },
        { path: "voice golive status", label: "Go Live" },
      ],
      actions: [],
      links: siteLinks(site, [
        { path: SITE.home, label: "歌單" },
        { path: SITE.room, label: "去她的房間" },
      ]),
      extra: [{ type: "muted", text: "點歌用 /song，你自己的設定在 /me。" }],
    },
    {
      id: "voice",
      label: "語音",
      description: "進出語音頻道、語音裡多話的程度",
      refresh: true,
      status: [{ path: "voice mode", label: "語音聊天模式" }],
      actions: [
        { id: "join", label: "加入我的語音頻道", path: "voice join", style: "primary" },
        { id: "leave", label: "離開語音頻道", path: "voice leave" },
        {
          id: "mode",
          label: "語音聊天模式",
          path: "voice mode",
          choice: { arg: "mode", placeholder: "語音聊天模式…", labels: MODE_LABELS },
        },
      ],
    },
    {
      id: "live",
      label: "直播",
      description: "開台、關台、場景與 Go Live",
      refresh: true,
      status: [
        { path: "stream status", label: "直播機" },
        { path: "voice golive status", label: "Go Live" },
      ],
      actions: [
        { id: "start", label: "開始直播", path: "stream start", style: "success" },
        { id: "stop", label: "結束直播", path: "stream stop", style: "danger" },
        { id: "scene", label: "切換場景", path: "stream scene" },
        {
          id: "golive-start",
          label: "開始 Go Live",
          path: "voice golive start",
          style: "success",
          ask: {
            title: "開始 Go Live",
            fields: [
              field("source", "推流來源（可留空）", {
                placeholder: "留空就用設定檔的 golive_source",
                required: false,
              }),
            ],
          },
        },
        { id: "golive-stop", label: "結束 Go Live", path: "voice golive stop", style: "danger" },
      ],
    },
    {
      id: "chat",
      label: "多話程度",
      description: "她在這個頻道和整個伺服器多話到什麼程度",
      refresh: true,
      intro: [
        "關閉：不回話。只回提及：被叫到才回。可以聊天：被叫到會回，也會自己插話（等級是上限）。",
        "整個伺服器的設定用在沒有自己設定的頻道。",
      ],
      status: [
        { path: "channel mode", label: "這個頻道的聊天等級" },
        { path: "channel activeness", label: "這個頻道的主動程度" },
        { path: "channel mode", label: "整個伺服器的聊天等級", args: WHOLE_SERVER },
        { path: "channel activeness", label: "整個伺服器的主動程度", args: WHOLE_SERVER },
      ],
      actions: [
        ...CHANNEL_TIERS.map(
          (tier): PanelAction => ({
            id: `tier-${tier.id}`,
            label: tier.label,
            path: "channel mode",
            args: { mode: tier.mode },
            style: tier.id === "off" ? "danger" : tier.id === "chatty" ? "success" : "secondary",
          }),
        ),
        {
          id: "mode",
          label: "更細的聊天等級",
          path: "channel mode",
          choice: { arg: "mode", placeholder: "這個頻道：更細的聊天等級…", labels: MODE_LABELS },
        },
        {
          id: "activeness",
          label: "主動程度",
          path: "channel activeness",
          choice: { arg: "level", placeholder: "這個頻道：主動程度…", labels: ACTIVENESS_LABELS },
        },
        {
          id: "space-mode",
          label: "整個伺服器的聊天等級",
          path: "channel mode",
          args: WHOLE_SERVER,
          choice: { arg: "mode", placeholder: "整個伺服器：聊天等級…", labels: MODE_LABELS },
        },
        {
          id: "space-activeness",
          label: "整個伺服器的主動程度",
          path: "channel activeness",
          args: WHOLE_SERVER,
          choice: {
            arg: "level",
            placeholder: "整個伺服器：主動程度…",
            labels: ACTIVENESS_LABELS,
          },
        },
      ],
    },
    {
      id: "safety",
      label: "緊急停止",
      description: "讓她閉嘴、關台，或解除",
      intro: [
        "按下後她立刻閉嘴、不再回話，直播、語音和唱歌都會關掉；指令與面板照常可用。",
        "解除後她會再開口，但語音、直播和唱歌不會自動回來。",
      ],
      actions: [
        { id: "pause", label: "緊急停止", path: "admin autonomy pause", style: "danger" },
        { id: "resume", label: "解除", path: "admin autonomy resume", style: "success" },
        { id: "status", label: "查看狀態", path: "admin autonomy status" },
      ],
    },
  ];
}

// ---- /song --------------------------------------------------------------------------------

function songPages(site: string | null): PanelPage[] {
  return [
    {
      id: "main",
      label: "歌單",
      description: "點歌、投票跳過",
      alwaysVisible: true,
      refresh: true,
      intro: ["她會用自己的聲音翻唱。歌名加上歌手比較準，也可以貼 YouTube 或 bilibili 連結。"],
      status: [{ path: "queue song list", label: "歌單" }],
      actions: [
        {
          id: "request",
          label: "點歌",
          path: "queue song request",
          style: "primary",
          ask: {
            title: "點歌",
            fields: [
              field("song", "歌名或 YouTube / bilibili 連結", {
                placeholder: "例如：櫻ノ詩 / 歌手",
              }),
              field("key", "升降幾個半音（-6 到 6，可留空）", {
                placeholder: "0",
                required: false,
              }),
              field("backing", "伴唱（可留空）", {
                placeholder: "原曲伴唱 / 不要伴唱 / 伴唱也轉 / 清唱",
                required: false,
              }),
            ],
          },
        },
        { id: "voteskip", label: "投票跳過", path: "queue song voteskip" },
        { id: "list", label: "貼到頻道", path: "queue song list" },
        { id: "skip", label: "跳過這首", path: "queue song skip" },
        {
          id: "stop",
          label: "停止並清空",
          path: "queue song stop",
          style: "danger",
          confirm: "確定要停止唱歌並清空歌單嗎？",
        },
      ],
      links: siteLinks(site, [{ path: SITE.home, label: "網站上的歌單" }]),
    },
  ];
}

// ---- /me ----------------------------------------------------------------------------------

function mePages(policyUrl: string | null, her: Character, site: string | null): PanelPage[] {
  const policyLink: CardButton[] = policyUrl
    ? [{ id: "policy", label: "隱私政策", style: "secondary", url: policyUrl }]
    : [];
  const noPolicy: CardBlock[] = policyUrl
    ? []
    : [{ type: "muted", text: "管理者還沒有提供隱私政策的連結。" }];
  const exportAction: PanelAction = { id: "export", label: "匯出", path: "me memory export" };
  const forgetAll: PanelAction = {
    // The operation asks before it deletes anything.
    id: "forget-all",
    label: "全部忘記",
    path: "me memory forget",
    args: { target: "all" },
    style: "danger",
  };
  return [
    {
      id: "home",
      label: "你",
      description: "只有你看得到",
      alwaysVisible: true,
      refresh: true,
      status: [
        { path: "me wallet", label: "錢包" },
        { path: "me quests", label: "今天的任務" },
      ],
      actions: [{ id: "checkin", label: "簽到", path: "me checkin", style: "primary" }],
      nav: ["gifts", "privacy", "memory", "profile", "access"],
      links: siteLinks(site, [
        { path: SITE.me, label: "開啟會員頁" },
        { path: SITE.room, label: `去${her.pronoun}的房間` },
      ]),
      extra: site === null ? [] : [{ type: "muted", text: "轉帳、排行榜、樂透和懸賞都在會員頁。" }],
    },
    {
      id: "gifts",
      label: `送${her.pronoun}東西`,
      description: `餵${her.pronoun}，或自己取名送一樣東西`,
      status: [{ path: "me feed", label: `${her.pronoun}現在` }],
      actions: [
        { id: "rice", label: "餵一碗", path: "me feed", args: { item: "rice" } },
        { id: "big-bowl", label: "餵鋼盆", path: "me feed", args: { item: "big_bowl" } },
        {
          // Anything they name: a quote first, charged only on 確認.
          id: "gift",
          label: "送別的",
          path: "me feed",
          style: "primary",
          ask: {
            title: `自己取名送${her.pronoun}（先報價，確認才扣）`,
            fields: [field("thing", "想送什麼，例如「一杯珍奶」", { maxLength: 24 })],
          },
        },
      ],
      links: siteLinks(site, [{ path: SITE.gifts, label: "送過的東西" }]),
    },
    {
      id: "privacy",
      label: "隱私",
      description: "按一下就切換，隨時可以改回來",
      actions: [
        { id: "dm", label: "私訊我", path: "me privacy", toggle: { key: "dm", arg: "dm" } },
        {
          id: "approach",
          label: "主動找我",
          path: "me privacy",
          toggle: { key: "approach", arg: "approach" },
        },
        {
          id: "presence",
          label: "看我的狀態",
          path: "me privacy",
          toggle: { key: "presence", arg: "presence" },
        },
        {
          id: "consent",
          label: "語音收音",
          path: "voice consent",
          toggle: { key: "consent", arg: "state" },
        },
        exportAction,
        forgetAll,
      ],
      links: policyLink,
      extra: noPolicy,
    },
    {
      id: "memory",
      label: `${her.pronoun}記得的事`,
      description: `${her.pronoun}記得的關於你的事`,
      intro: ["可以查看、匯出或刪除。刪除前會再確認一次。"],
      actions: [
        { id: "show", label: "查看", path: "me memory show", style: "primary" },
        {
          id: "forget",
          label: "忘記某件事",
          path: "me memory forget",
          ask: {
            title: "忘記某件事",
            fields: [field("target", "關鍵字", { placeholder: "她記得的內容裡的字" })],
          },
        },
        exportAction,
        forgetAll,
      ],
    },
    {
      id: "profile",
      label: "你的資料",
      description: `${her.pronoun}怎麼稱呼你、帳號連結、稱號、這一週的回顧`,
      status: [{ path: "me profile", label: `${her.pronoun}對你的印象` }],
      actions: [
        {
          id: "call",
          label: "改稱呼",
          path: "me call",
          ask: {
            title: `${her.pronoun}怎麼稱呼你`,
            fields: [field("name", "稱呼", { placeholder: "輸入「清除」取消", maxLength: 20 })],
          },
        },
        {
          id: "link",
          label: "連結其他帳號",
          path: "me link",
          ask: {
            title: "連結其他帳號",
            fields: [
              field("code", "連結代碼（可留空）", {
                placeholder: "留空 = 取得代碼，到另一個帳號輸入",
                required: false,
              }),
            ],
          },
        },
        { id: "titles", label: "稱號和成就", path: "me titles" },
        { id: "week", label: "這一週", path: "me week" },
      ],
    },
    {
      // What the admin site has no page for: scoped node overrides, and why someone has a role.
      id: "access",
      label: "權限（管理）",
      description: "覆寫角色的權限節點、查詢某人在這裡的角色",
      actions: [
        {
          id: "whois",
          label: "查詢某人的角色",
          path: "admin role whois",
          ask: {
            title: "查詢角色",
            fields: [field("user", "使用者 ID 或 @提及（留空 = 你自己）", { required: false })],
          },
        },
        ...(["allow", "deny", "clear"] as const).map(
          (op): PanelAction => ({
            id: `perm-${op}`,
            label: { allow: "允許權限", deny: "禁止權限", clear: "清除覆寫" }[op],
            path: `admin perm ${op}`,
            ask: {
              title: { allow: "允許權限節點", deny: "禁止權限節點", clear: "清除權限覆寫" }[op],
              fields: [
                ROLE_FIELD,
                field("node", "權限節點", { placeholder: "例如 queue.skip 或 queue.*" }),
                SCOPE_FIELD,
              ],
            },
          }),
        ),
      ],
    },
  ];
}

// ---- registration -------------------------------------------------------------------------

export interface PanelsOptions {
  services?: ServiceLookup | null;
  /** The privacy policy link shown on `/me`. */
  policyUrl?: string | null;
  /** The site's origin; without one the panels have no links to it. */
  site?: string | null;
}

/** The three panels (see the page tables above). */
export function panelDefs(options: PanelsOptions = {}): PanelDef[] {
  const policyUrl = options.policyUrl?.trim() || null;
  const site = options.site ?? null;
  // Who she is in this profile (docs/archive/design/v5-profiles.md); Miyoria without a running Core.
  const her = options.services?.get(CharacterKey) ?? DEFAULT_CHARACTER;
  return [
    {
      command: "me",
      title: "我的面板",
      description: "你的錢包、任務、隱私，還有她記得的事",
      ephemeral: true,
      selector: false,
      pages: mePages(policyUrl, her, site),
    },
    {
      command: "song",
      title: "點歌",
      description: "點歌、看歌單、投票跳過",
      args: [
        argSpec("song", "歌名（加上歌手更準）或 YouTube / bilibili 連結", ArgKind.string, {
          required: false,
        }),
      ],
      // `/song song:…` asks for the song at once.
      run: { arg: "song", path: "queue song request" },
      pages: songPages(site),
    },
    {
      command: "miyo",
      title: `${her.name} 控制面板`,
      description: "語音、直播、她在這裡多話的程度與緊急停止",
      pages: miyoPages(site),
    },
  ];
}

/** Registers the panels. */
export function registerPanels(registry: CommandRegistry, options: PanelsOptions = {}): void {
  for (const def of panelDefs(options)) {
    registerPanelCommand(registry, def, { services: options.services ?? null });
  }
}
