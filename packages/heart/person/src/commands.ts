// `me profile | week | call | link` (the `/me` panel) and `admin person show` (the person menu), on the
// heart's rows. Changing someone's row is on the admin panel. System text is neutral; the one
// line in her own voice is the flavour line of `me profile`: one per tier of the whole scale (`RELATIONSHIP_LABELS`), so a
// close tier never falls back to the line for a stranger.

import {
  ArgKind,
  argSpec,
  type CardBlock,
  type CommandRegistry,
  type CommandReply,
  cardReply,
  commandSpec,
  type Invocation,
  notice,
  parseAccount,
  pictureParts,
  type ReplyFile,
} from "@miyoria/commands";
import {
  type AccountRef,
  type AdminProfilePicture,
  type PersonId,
  type Pictures,
  type RelationshipLabel,
  relationshipLabel,
  tierStanding,
  toTimestamp,
} from "@miyoria/types";
import type { LinkOutcome, PeopleDirectory } from "./directory.js";
import { BLOCKED_TAG, type HeartPerson, hasTag } from "./model.js";
import { bondPlace } from "./place.js";
import type { BondRingImageSpec, BondRingImages } from "./ring-image.js";
import { dayStart, localDay } from "./rules.js";

/** Paths registered by `registerCommands`. */
export const PATHS: readonly string[] = [
  "me profile",
  "me week",
  "me call",
  "me link",
  "admin person show",
];

const MAX_CALL_NAME_CHARS = 20;

/** Whether a call name passes moderation; `null` when it does (or nothing can screen it). */
export type ScreenCallName = (call: string) => Promise<string | null>;

/** Where the ring's pictures come from, asked each time (the renderer may start after this). */
export type RingImages = () => BondRingImages | undefined;

/**
 * Where the picture messages come from (docs/archive/design/v5-play.md §11.5): the owner's card of
 * someone in place of the bare ring, a member's week. Asked each time; without it the ring and the text stay.
 */
export type PictureSource = () => Pictures | undefined;

/** The name of the ring's picture on a reply. */
const RING_FILE = "bond-ring.png";

/** The ring as a file block and the file to send with it; `null` without a renderer. */
async function ringFile(
  images: RingImages,
  spec: BondRingImageSpec,
): Promise<{ block: CardBlock; file: ReplyFile } | null> {
  const renderer = images();
  if (renderer === undefined) return null;
  try {
    const data = await renderer.png(spec);
    return {
      block: { type: "file", name: RING_FILE },
      file: { name: RING_FILE, data, contentType: "image/png" },
    };
  } catch {
    // A card without the picture is still the card.
    return null;
  }
}

/** Registers the people commands. Undo with `unregisterCommands`. */
export function registerCommands(
  registry: CommandRegistry,
  people: PeopleDirectory,
  screen: ScreenCallName = async () => null,
  images: RingImages = () => undefined,
  pictures: PictureSource = () => undefined,
  /** How texts refer to her. */
  her = "她",
): void {
  registry.register(
    commandSpec("me profile", `${her}對你的印象與${her}怎麼稱呼你`, {
      permission: "me.profile",
      ephemeral: true,
    }),
    (inv) => profile(people, inv),
  );

  registry.register(
    commandSpec("me week", "你這一週的回顧", { permission: "me.profile", ephemeral: true }),
    (inv) => week(people, pictures, inv),
  );

  registry.register(
    commandSpec("me call", `設定${her}怎麼稱呼你`, {
      args: [argSpec("name", `想讓${her}怎麼稱呼你（輸入「清除」取消）`, ArgKind.string)],
      permission: "me.call",
      ephemeral: true,
    }),
    (inv) => setCall(people, screen, inv, inv.str("name") ?? ""),
  );

  registry.register(
    commandSpec("me link", "把你的其他帳號連到同一個人（不帶代碼 = 取得代碼）", {
      args: [argSpec("code", "另一個帳號取得的連結代碼", ArgKind.string, { required: false })],
      permission: "me.link",
      ephemeral: true,
    }),
    (inv) => link(people, inv),
  );

  registry.register(
    commandSpec("admin person show", `查看${her}對某人的詳細數值`, {
      args: [argSpec("user", "要看的人（@提及、platform:id 或名字）", ArgKind.user)],
      permission: "admin.person.show",
      ephemeral: true,
    }),
    async (inv) => {
      const user = inv.str("user") ?? "";
      const person = await findPerson(people, inv, user);
      if (person === null) return notice("warn", `找不到「${user.trim()}」這個人。`);
      const name = people.displayName(person) ?? user.trim();
      return show(people, images, person, name, people.clock.now(), pictures);
    },
  );
}

export function unregisterCommands(registry: CommandRegistry): void {
  for (const path of PATHS) registry.unregister(path);
}

const UNAVAILABLE = "帳號連結目前無法使用。";

function linkReply(outcome: LinkOutcome): CommandReply {
  switch (outcome.type) {
    case "linked":
      return notice("success", "已連結：這兩個帳號現在屬於同一個人。");
    case "already_linked":
      return notice("info", "這兩個帳號已經連結過了。");
    case "same_account":
      return notice("warn", "請用另一個帳號輸入這個代碼。");
    case "invalid_code":
      return notice("warn", "代碼無效或已過期。");
    case "too_many_attempts":
      return notice("warn", "嘗試次數過多，請稍後再試。");
    case "unavailable":
      return notice("error", UNAVAILABLE);
  }
}

async function issueCode(people: PeopleDirectory, inv: Invocation): Promise<CommandReply> {
  const issued = await people.issueLinkCode(
    inv.invoker,
    inv.invoker_display_name,
    people.clock.now(),
  );
  if (issued === null) return notice("error", UNAVAILABLE);
  return cardReply(
    [
      { type: "text", text: `你的連結代碼：\`${issued}\`` },
      {
        type: "muted",
        text: `請在 10 分鐘內用另一個帳號打 /me，到「你的資料」的「連結其他帳號」輸入`,
      },
    ],
    { title: "帳號連結", accent: "info", ephemeral: true },
  );
}

async function link(people: PeopleDirectory, inv: Invocation): Promise<CommandReply> {
  const code = inv.str("code")?.trim() ?? "";
  if (code === "") return issueCode(people, inv);
  const outcome = await people.redeemLinkCode(
    inv.invoker,
    inv.invoker_display_name,
    code,
    people.clock.now(),
  );
  return linkReply(outcome);
}

const NOT_RESPONDING = () => notice("warn", "她目前不會回應你。");
export const CLEAR_WORDS: ReadonlySet<string> = new Set(["清除", "取消", "reset", "clear", "-"]);

/** The tier name of someone: the one ladder, 陌生人 before there is a row or anything done. */
export function labelOf(row: HeartPerson | null): RelationshipLabel {
  return row === null ? "陌生人" : relationshipLabel({ affinity: row.bond, met: metOf(row) });
}

/** Whether she has met `row`'s person: anything done with her, or a bond off 0. */
export function metOf(row: Pick<HeartPerson, "interactions" | "bond">): boolean {
  return row.interactions > 0 || row.bond !== 0;
}

/**
 * Her line for each tier, in her voice (shown as a quote on the `/me` panel). Every tier of
 * `RELATIONSHIP_LABELS` has one: the record's type asks for all of them.
 */
export const FEELINGS: Readonly<Record<RelationshipLabel, string>> = {
  很討厭: "……你自己心裡有數。",
  討厭: "老實說，我現在不太想理你。",
  陌生人: "你誰啊？我們又不熟。",
  認識: "嗯……算是認識的人吧。",
  朋友: "勉、勉強算是朋友啦。",
  好朋友: "哼，你算是我的好朋友……不准得意喔。",
  摯友: "你、你是我最重要的朋友之一啦……這種話不要讓我說第二次！",
  知心: "跟你說話好像不用想太多……才、才不是在誇你！",
  知己: "你懂我在想什麼……有時候懂太多了，討厭。",
  至交: "這麼久了你還在，算你有毅力啦。……我也是。",
  莫逆之交: "我們之間不用客氣——但你還是要對我好一點喔。",
  心有靈犀: "我還沒說你就知道了……不准偷看我在想什麼！",
  形影不離: "你不在的時候總覺得少了點什麼……才、才沒有很想你！",
  宛若家人: "你已經跟家人差不多了啦……所以不准隨便消失。",
  生死之交: "不管發生什麼，我都站你這邊。……聽到就好，不准回答。",
  命運相連: "大概是註定要被你纏上吧。……嗯，不討厭就是了。",
  無可取代: "沒有人能取代你。這句話只說一次，給我記好。",
  心之所歸: "繞了一大圈，最後還是想回到你這裡。……笑什麼啦！",
  永恆羈絆: "就算過了很久很久，我也會在這裡。說好了，不准忘記。",
};

async function profile(people: PeopleDirectory, inv: Invocation): Promise<CommandReply> {
  const now = people.clock.now();
  const person = await people.resolve(inv.invoker, inv.invoker_display_name, now);
  if (person === null) return notice("error", "無法讀取你的資料。");
  const row = people.heart.get(person);
  if (row !== null && hasTag(row, BLOCKED_TAG)) return NOT_RESPONDING();
  const tier = labelOf(row);
  // What they read is the tier with its stage (H10); her line goes by the tier.
  const shown = row === null ? tier : tierStanding({ affinity: row.bond, met: metOf(row) }).label;
  const callName = row?.call_name ?? null;
  return cardReply(
    [
      {
        type: "text",
        text: [
          `關係：${shown}`,
          callName !== null ? `她怎麼稱呼你：「${callName}」` : "她怎麼稱呼你：尚未設定",
        ].join("\n"),
      },
      // Her own voice: the one place a system card quotes her.
      { type: "text", text: `> ${FEELINGS[tier]}` },
    ],
    { accent: "brand" },
  );
}

/**
 * Their week as a picture (docs/archive/design/v5-play.md §11.5), from what their member page shows
 * them; its one-line summary is the text, and all of it when it cannot be drawn.
 */
async function week(
  people: PeopleDirectory,
  pictures: PictureSource,
  inv: Invocation,
): Promise<CommandReply> {
  const now = people.clock.now();
  const person = await people.resolve(inv.invoker, inv.invoker_display_name, now);
  if (person === null) return notice("error", "無法讀取你的資料。");
  const row = people.heart.get(person);
  if (row !== null && hasTag(row, BLOCKED_TAG)) return NOT_RESPONDING();
  const who = { account: inv.invoker, name: inv.invoker_display_name };
  const result = await pictures()
    ?.forMember(who, "week")
    .catch(() => null);
  if (!result) return notice("info", "這一週的回顧現在看不到。");
  const title = `${inv.invoker_display_name} 的這一週`;
  const parts = pictureParts(result.file);
  if (parts.blocks.length === 0) {
    return cardReply([{ type: "text", text: result.alt }], { title, accent: "brand" });
  }
  // The picture says it all on Discord; a text platform reads its summary.
  const reply = cardReply(parts.blocks, { title, accent: "brand", files: parts.files });
  return { ...reply, text: `${title}\n${result.alt}` };
}

async function setCall(
  people: PeopleDirectory,
  screen: ScreenCallName,
  inv: Invocation,
  rawCall: string,
): Promise<CommandReply> {
  const now = people.clock.now();
  const person = await people.resolve(inv.invoker, inv.invoker_display_name, now);
  if (person === null) return notice("error", "無法讀取你的資料。");
  const row = people.heart.get(person);
  if (row !== null && hasTag(row, BLOCKED_TAG)) return NOT_RESPONDING();
  const call = rawCall.trim();
  if (CLEAR_WORDS.has(call)) {
    people.heart.edit(person, { call_name: null }, { now });
    return notice("success", "已清除稱呼，她會用一般的方式稱呼你。");
  }
  const why = checkCallName(call) ?? (await screen(call));
  if (why !== null) return notice("warn", why);
  if (labelOf(row) === "很討厭") return notice("warn", "她目前不接受你設定稱呼。");
  people.heart.edit(person, { call_name: call }, { now });
  return notice("success", `已設定：她會稱呼你「${call}」。`);
}

/** Rejects names she would not use by their shape: too long, links, mentions, markup. */
export function checkCallName(call: string): string | null {
  const len = [...call].length;
  if (len === 0) return "稱呼不能是空的。";
  if (len > MAX_CALL_NAME_CHARS) return `稱呼最多 ${MAX_CALL_NAME_CHARS} 個字。`;
  if (/[\n@<>`]/.test(call) || call.includes("://")) {
    return "稱呼不能包含連結、提及或特殊符號。";
  }
  return null;
}

/** What moderation says of a call name she would use: `null` passes. */
export const UNFIT_CALL_NAME = "這個稱呼不適合，請換一個。";

/** One decimal. */
function fixed1(v: number): string {
  return v.toFixed(1);
}

/** `%Y-%m-%d %H:%M UTC`. */
function utcMinutes(ts: string): string {
  const iso = toTimestamp(Date.parse(ts));
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

async function show(
  people: PeopleDirectory,
  images: RingImages,
  person: PersonId,
  name: string,
  now: number,
  pictures: PictureSource = () => undefined,
): Promise<CommandReply> {
  const r = people.heart.get(person);
  if (r === null) return notice("info", `她和 ${name} 還沒有任何互動。`);
  const lines = [
    `羈絆 ${fixed1(r.bond)}／信任 ${fixed1(r.trust)}／熟悉 ${fixed1(r.familiarity)} → ${labelOf(r)}`,
    `標籤：${r.tags.length === 0 ? "無" : r.tags.join("、")}`,
    `稱呼：${r.call_name ?? "未設定"}`,
    `互動 ${r.interactions} 次，最後一次：${r.last_interaction === null ? "從未" : utcMinutes(r.last_interaction)}`,
  ];
  const rules = people.heart.rules;
  const day = localDay(now, rules);
  const today = people.heart.log.changesBetween(
    person,
    toTimestamp(dayStart(day, rules)),
    toTimestamp(dayStart(day + 1, rules)),
  );
  if (today.length > 0) {
    const sum = (field: string, up: boolean) =>
      today
        .filter((e) => e.change.field === field && (up ? e.change.delta > 0 : e.change.delta < 0))
        .reduce((n, e) => n + Math.abs(e.change.delta), 0);
    lines.push(
      `今天：羈絆 +${fixed1(sum("bond", true))}／-${fixed1(sum("bond", false))}，` +
        `信任 +${fixed1(sum("trust", true))}／-${fixed1(sum("trust", false))}`,
    );
  }
  const impression = r.impression.trim() === "" ? "（尚無）" : r.impression.trim();
  lines.push(`印象：${impression}`);
  // The owner's card has the eight numbers and the bond on the ring's heart; else the ring alone.
  const place = bondPlace(r.bond);
  let picture: Awaited<ReturnType<Pictures["render"]>> = null;
  try {
    picture = (await pictures()?.render("profile", adminCard(r, name, place))) ?? null;
  } catch {
    picture = null;
  }
  const drawn = picture === null ? await ringFile(images, { ...place.ring, value: r.bond }) : null;
  const parts = pictureParts(picture);
  const blocks: CardBlock[] = [
    ...parts.blocks,
    ...(drawn === null ? [] : [drawn.block]),
    { type: "text", text: lines.join("\n") },
    { type: "muted", text: `person ${person}` },
  ];
  const files = drawn === null ? parts.files : [drawn.file];
  return cardReply(blocks, {
    title: name,
    accent: "neutral",
    ...(files.length === 0 ? {} : { files }),
  });
}

/** The owner's card of someone: the numbers of their row. */
function adminCard(
  r: HeartPerson,
  name: string,
  place: ReturnType<typeof bondPlace>,
): AdminProfilePicture {
  return {
    variant: "admin",
    name,
    bond: r.bond,
    ring: place.ring,
    tier_label: place.tier_label,
    next_label: place.next_label,
    tier_progress: place.tier_progress,
    values: {
      trust: r.trust,
      familiarity: r.familiarity,
      warmth: r.warmth,
      respect: r.respect,
      ease: r.ease,
      grudge: r.grudge,
      longing: r.longing,
      rapport: r.rapport,
    },
    call_name: r.call_name,
    tags: [...r.tags],
    interactions: r.interactions,
  };
}

/**
 * Resolves the `user` argument (mentions are already reduced to ids by the registry):
 * `platform:id`, a bare numeric id on the invoker's platform, or a unique display name she
 * knows.
 */
async function findPerson(
  people: PeopleDirectory,
  inv: Invocation,
  user: string,
): Promise<PersonId | null> {
  const s = user.trim();
  if (s === "") return null;
  let account: AccountRef | null = null;
  if (/^[0-9]+$/.test(s)) {
    account = { platform: inv.context.platform, id: s };
  } else if (s.includes(":")) {
    try {
      account = parseAccount(s);
    } catch {
      account = null;
    }
  }
  if (account !== null) return people.resolve(account, null, people.clock.now());
  const named = people.peopleNamed(s);
  return named.length === 1 ? (named[0] as PersonId) : null;
}
