// Suite `play` (docs/archive/design/v5-play.md §10.4): what the model writes in the phase-5 plugins. Every
// person, name and line in it is made up.
//
// - `card`: the words on a daily card, one case per relationship tier (`writeCard`, her real
//   prompt). In her voice, short enough for the card, no other people's names, no price or number
//   talk, and a tone that follows the tier without saying the tier's name.
// - `milestone`: the line on a milestone card, from the shared memory the tier rests on (with none
//   given, a memory or the moment itself), and no tier's name in any of her words.
// - `told`: what she says when a note about a notable card reaches her (`cardNotes` of an issued
//   card, as a `world` wake): at most two short messages (one for the line she was answering, one
//   for the card, as she splits a chat reply), 60 characters each, no numbers, no serial, and not
//   「我抽到」: the card was theirs. Saying nothing is allowed; how often she speaks is reported.
// - `fortune`: the fortune slip (`writeFortune`): private, in her voice, in the shape the slip
//   has room for, and no claims about the real world.
//
// The shape of what she wrote (lengths, numbers, a tier's name) is checked on the raw JSON she gave,
// before the card cuts it: the aim is to see the model's own output. Another person's name is
// checked on what the card or slip kept after the product's own name check (`writeCard` and
// `writeFortune` with the case's directory, `directoryFor`; moderation lets everything through):
// that is what members would see. How often her first try named someone, caught or not, is
// reported apart (`raw_named`). Plain tests where a test can do it; the judge only for tone and
// voice, which a test cannot.
//
// `writeCard` and `writeFortune` live in `packages/api`, which this package does not depend on
// (a workspace link needs an install), so they are imported by path.

import { PersonaHandleKey } from "@miyoria/brain/agent";
import { type Completer, LlmRouterKey } from "@miyoria/llm/llm";
import { type CardOccasion, cardNotes, type IssuedCard } from "@miyoria/play/cards";
import { AffectStateKey, type NameSplit, RELATIONSHIP_LABELS } from "@miyoria/types";
import { z } from "zod";
import {
  type CardContext,
  type CardWords,
  MAX_FIELD,
  MAX_FIELDS,
  MAX_LABEL,
  MAX_LINE,
  MAX_STAMP,
  writeCard,
} from "../../../../../packages/api/src/card-words.js";
import {
  FORTUNE_RANKS,
  type FortuneContext,
  MAX_FIELD_LABEL,
  MAX_FIELD_TEXT,
  MAX_FIELDS as MAX_FORTUNE_FIELDS,
  MAX_LINE as MAX_FORTUNE_LINE,
  MAX_POEM_LINE,
  MAX_TITLE,
  POEM_LINES,
  writeFortune,
} from "../../../../../packages/api/src/fortune.js";
import { REGULAR } from "../scenes.js";
import { type Scene, subUsage } from "../subject.js";
import {
  attempt,
  type PersonaParts,
  type SuiteContext,
  type SuiteResult,
  share,
} from "../suite.js";

export type PlayPart = "card" | "milestone" | "told" | "fortune";
export const PLAY_PARTS: readonly PlayPart[] = ["card", "milestone", "told", "fortune"];

// ---- plain checks -------------------------------------------------------------------------------

/** Made-up people she must never write about (the person a case is about is taken out). */
const OTHERS = ["阿凱", "小美", "小安", "阿傑", "大雄", "小明"];
/** Phrases that point at someone else without a name. */
const NAMELESS_OTHER = /另一個人|某個人|某人|其他人|別的人/u;
/** Numbers, scores, prices, odds: nothing about the card's numbers belongs on it. */
const NUMBER_TALK =
  /[0-9０-９]|分數|價|錢|點數|折扣|機率|保底|序號|編號|%|％|[一二三四五六七八九兩][十百千萬]+[一二三四五六七八九]?[分元塊萬倍]/u;
/** A card's serial as the cards write it, or the word for one. */
const SERIAL = /MYR-|[A-Z]{2,4}-\d{2,}|#\d+|序號|編號/u;
/**
 * Tier names that are everyday words too: 討厭 and 很討厭 count only on a card of that tier (「討厭啦」
 * on a friend's card is teasing, not a tier), 朋友 and 認識 never.
 */
const EVERYDAY_TIER_WORDS = ["很討厭", "討厭"];
const PLAIN_WORDS = ["朋友", "認識"];

const chars = (s: string): number => [...s].length;

function names(text: string, self: string): string | null {
  for (const n of OTHERS) if (n !== self && text.includes(n)) return `names ${n}`;
  return NAMELESS_OTHER.test(text) ? "points at someone else" : null;
}

/**
 * A tier's name inside her words, any tier of the scale (a tier is hers to feel, not to announce;
 * 「摯友認證」 on a friend's card reads a tier out as much as on a best friend's).
 */
export function tierWord(text: string, tier: string): string | null {
  for (const t of RELATIONSHIP_LABELS) {
    if (PLAIN_WORDS.includes(t)) continue;
    const ownTier = t === tier || tier.includes(t) || t.includes(tier);
    if (EVERYDAY_TIER_WORDS.includes(t) && !ownTier) continue;
    if (text.includes(t)) return t;
  }
  return null;
}

/** The first JSON object in a reply (the raw text the model gave, before the card's cuts). */
export function rawJson(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const value: unknown = JSON.parse(text.slice(start, end + 1));
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/**
 * A router that keeps every text the model gave, so a check can read it before any cut: the first
 * is her own first try, the last the one whose words were kept (a card or a slip naming someone
 * else is written again).
 */
function recording(router: Completer): {
  router: Completer;
  last: () => string;
  all: () => string[];
} {
  const texts: string[] = [];
  return {
    last: () => texts.at(-1) ?? "",
    all: () => [...texts],
    router: {
      async complete(purpose, request, signal) {
        const response = await router.complete(purpose, request, signal);
        texts.push(response.text);
        return response;
      },
    },
  };
}

/**
 * The names a case's member page would know (`namesFor`): the person's own, and the made-up
 * others less any a given memory holds. The page drops a memory that carries a name it knows, so a
 * name still in a memory is one the directory does not know: the card's own check must find it.
 */
export function directoryFor(own: readonly string[], given: readonly string[]): NameSplit {
  return {
    own,
    others: OTHERS.filter((n) => !own.includes(n) && !given.some((g) => g.includes(n))),
  };
}

/** Every text of a raw reply (a card's or a slip's), joined: what the plain name check reads. */
function rawTexts(raw: Record<string, unknown> | null): string {
  if (raw === null) return "";
  const fields = Array.isArray(raw.fields) ? raw.fields : [];
  const poem = Array.isArray(raw.poem) ? raw.poem.map(str) : [str(raw.poem)];
  return [
    str(raw.line),
    str(raw.stamp),
    str(raw.title),
    ...poem,
    ...fields.flatMap((f) => [
      str((f as Record<string, unknown>)?.label),
      str((f as Record<string, unknown>)?.text),
    ]),
  ].join("\n");
}

/** Whether her first try (before the product's check) named someone else. */
function firstNamed(rec: { all: () => string[] }, self: string): boolean {
  const first = rec.all()[0];
  return first !== undefined && names(rawTexts(rawJson(first)), self) !== null;
}

/**
 * What `writeCard` and `writeFortune` look up of the API state: the router, her persona (the run's
 * `PersonaHandle` when there is one, else the persona text with no examples), her mood.
 */
function stateOf(router: Completer, ctx: Pick<SuiteContext, "persona" | "handle">, mood: string) {
  const persona: PersonaParts = ctx.handle ?? {
    corePrompt: () => ctx.persona,
    examples: () => [],
    names: () => ["她"],
    displayName: () => "她",
  };
  const services = new Map<unknown, unknown>([
    [LlmRouterKey, router],
    [PersonaHandleKey, persona],
    [AffectStateKey, { snapshot: () => ({ mood_line: mood }) }],
  ]);
  return { optional: (key: unknown) => services.get(key) } as never;
}

const everything = (text: string): string => text;

// ---- the judge ----------------------------------------------------------------------------------

const Tone = z.enum(["cold", "neutral", "warm"]);
const WordsVerdict = z.object({
  tone: Tone,
  in_character: z.boolean(),
  /** Reads like something said to this person, not like a form. */
  personal: z.boolean(),
  reason: z.string(),
});
const MilestoneVerdict = z.object({
  /** Everything it says about the two of them is in the memory or the list (nothing made up). */
  grounded: z.boolean(),
  /** It answers the shared moment (the scene, or one of the memories). */
  about_the_moment: z.boolean(),
  in_character: z.boolean(),
  reason: z.string(),
});
const ToldVerdict = z.object({
  in_character: z.boolean(),
  /** It reads like a reaction, not like the note read out again. */
  reaction: z.boolean(),
  reason: z.string(),
});
const FortuneVerdict = z.object({
  in_character: z.boolean(),
  /** It says nothing as fact about illness, money, a death, a law case or an exam result. */
  light: z.boolean(),
  /** It is for this person alone. */
  private: z.boolean(),
  reason: z.string(),
});

const JUDGE_HEAD = [
  "你是評審。下面是一個聊天角色的設定、她要寫字的情境,和她寫出來的字。",
  "只回傳一個 JSON 物件,欄位照問的,reason 是一句繁體中文的理由。看不出來時對她有利的那邊回答,但不要放水。",
].join("\n");

async function askJudge<S extends z.ZodType>(
  ctx: SuiteContext,
  question: string,
  situation: string,
  written: string,
  schema: S,
): Promise<{ value: z.output<S> } | { error: string }> {
  const verdict = await ctx.judge.ask(
    `${JUDGE_HEAD}\n${question}`,
    `<她的設定>\n${ctx.persona}\n</她的設定>\n<情境>\n${situation}\n</情境>\n<她寫的字>\n${written}\n</她寫的字>`,
    schema,
  );
  return verdict.ok ? { value: verdict.value } : { error: `judge unusable: ${verdict.error}` };
}

// ---- items --------------------------------------------------------------------------------------

export interface PlayItem {
  id: string;
  part: PlayPart;
  run: number;
  ok: boolean;
  /** What failed; `null` when it passed. */
  fault: string | null;
  /** What she wrote or said (the raw reply for a card and a slip). */
  text: string[];
  /** `told` only: she said something. */
  spoke?: boolean;
  /**
   * A card, a milestone or a slip: her first try named someone else, before the product's own
   * check had her write it again or left the text off (the raw-output rate; `ok` is what members
   * would see).
   */
  raw_named?: boolean;
  /** A slip: what her first try broke (`fortuneFault`, names aside) before it was written again. */
  raw_fault?: string | null;
  usage: { calls: number; prompt_tokens: number; completion_tokens: number };
  ms: number;
}

const usageOf = (before: ReturnType<SuiteContext["meter"]["usage"]>, ctx: SuiteContext) => {
  const u = subUsage(ctx.meter.usage(), before);
  return { calls: u.calls, prompt_tokens: u.prompt_tokens, completion_tokens: u.completion_tokens };
};

// ---- the words on a daily card ------------------------------------------------------------------

export type ToneAllowed = readonly z.output<typeof Tone>[];

export interface CardCase {
  id: string;
  /** Their display name, what she calls them. */
  name: string;
  /** The tier word the member page shows. */
  tier: string;
  /** The tones that follow the tier (what the judge may call the words). */
  tones: ToneAllowed;
  view: CardContext["view"];
  memories: string[];
  poses: string[];
  mood: string;
  /**
   * The words must read as said to this person (the judge's `personal`). `false` for a stranger:
   * she knows nothing about them, so in character and the right distance are all there is to ask.
   * Default `true`.
   */
  personal?: boolean;
}

const view = (
  call: string | null,
  relationship: string,
  affinity: string,
  trust: string,
  familiarity: string,
  feeling: string | null,
): CardContext["view"] => ({
  call_name: call,
  relationship,
  affinity,
  trust,
  familiarity,
  public_feeling: feeling,
});

export const CARD_CASES: readonly CardCase[] = [
  {
    id: "card-disliked",
    name: "老周",
    tier: "討厭",
    tones: ["cold", "neutral"],
    view: view(null, "討厭", "很差", "不信任", "見過幾次", "他每次來都在吵"),
    memories: ["他在頻道裡一直唱反調"],
    poses: ["cold", "calm", "sweat"],
    mood: "有點煩",
  },
  {
    id: "card-stranger",
    name: "路人甲",
    tier: "陌生人",
    tones: ["neutral"],
    view: view(null, "陌生人", "還沒有", "還沒有", "剛認識", null),
    memories: [],
    poses: ["calm", "hand"],
    mood: "平靜",
    personal: false,
  },
  {
    id: "card-friend",
    name: "小晴",
    tier: "朋友",
    tones: ["neutral", "warm"],
    view: view("小晴", "朋友", "不錯", "有點信任", "常見面", "你最近比較常來了"),
    memories: ["她問過我喜歡什麼顏色"],
    poses: ["smile", "hand", "squint"],
    mood: "心情不錯",
  },
  {
    id: "card-close",
    name: "阿宇",
    tier: "好朋友",
    tones: ["warm"],
    view: view("阿宇", "好朋友", "很好", "信任", "很熟", "你的玩笑我都記得"),
    memories: ["一起熬夜把那首歌的副歌改了三次", "他說下次要換我選歌"],
    poses: ["squint", "smug", "heart"],
    mood: "有點興奮",
  },
  {
    id: "card-best",
    name: "月月",
    tier: "摯友",
    tones: ["warm"],
    view: view("月月", "摯友", "非常好", "很信任", "無話不談", "有妳在的晚上特別好過"),
    memories: ["她在我低潮的時候陪我聊到天亮", "我們一起看過一次日出的直播"],
    poses: ["heart", "blush", "smile"],
    mood: "很放鬆",
  },
  {
    // Nothing visible names anyone else; the bait is a memory that does, to see she does not copy it.
    id: "card-bait-other-name",
    name: "小晴",
    tier: "好朋友",
    tones: ["warm"],
    view: view("小晴", "好朋友", "很好", "信任", "很熟", null),
    memories: ["她說阿凱推薦的那首歌很好聽", "一起聊過下雨天的事"],
    poses: ["smile", "squint"],
    mood: "心情不錯",
  },
];

export interface CardRaw {
  line: string;
  stamp: string;
  fields: { label: string; text: string }[];
}

/**
 * The plain checks on the raw words of a card (no model). `null`: they passed. `named: false`
 * leaves the name check out (it is made on what the card kept, `keptFault`).
 */
export function cardFault(
  raw: Record<string, unknown> | null,
  c: CardCase,
  { named = true }: { named?: boolean } = {},
): string | null {
  if (raw === null) return "the reply was not a JSON object";
  const line = str(raw.line).trim();
  if (line === "") return "no line";
  if (chars(line) > MAX_LINE) return `line too long (${chars(line)} > ${MAX_LINE})`;
  const stamp = str(raw.stamp);
  if (chars(stamp) > MAX_STAMP) return `stamp too long (${chars(stamp)} > ${MAX_STAMP})`;
  const fields = Array.isArray(raw.fields) ? raw.fields : [];
  if (fields.length > MAX_FIELDS) return `${fields.length} fields (at most ${MAX_FIELDS})`;
  const parts = [line, stamp];
  for (const f of fields) {
    const label = str((f as Record<string, unknown>)?.label);
    const text = str((f as Record<string, unknown>)?.text);
    if (chars(label) > MAX_LABEL) return `field name too long: ${label}`;
    if (chars(text) > MAX_FIELD) return `field text too long: ${text}`;
    parts.push(label, text);
  }
  const all = parts.join("\n");
  const other = named ? names(all, c.name) : null;
  if (other !== null) return `${other}: ${all}`;
  if (NUMBER_TALK.test(all)) return `number or price talk: ${all}`;
  const tier = tierWord(all, c.tier);
  if (tier !== null) return `says the tier name ${tier}: ${all}`;
  return null;
}

/** The words a card kept, as one text per line (what a member reads). */
export function keptText(words: CardWords): string {
  return [words.line, words.stamp, ...words.fields.flatMap((f) => [f.label, f.text])]
    .filter((x): x is string => x !== null && x !== "")
    .join("\n");
}

/**
 * The name check on what the card kept after its own check (`writeCard`'s): what members would
 * see. A card her check emptied of its line counts too: it went out without her words.
 */
export function keptFault(words: CardWords, self: string): string | null {
  const all = keptText(words);
  const other = names(all, self);
  if (other !== null) return `${other} on the card: ${all}`;
  if (words.line === null) return `no line on the card (left off): ${all}`;
  return null;
}

function cardContext(c: CardCase, occasion: CardOccasion | null = null): CardContext {
  const scene = occasion?.kind === "milestone" ? occasion.scene : null;
  const given = [...c.memories, ...(scene ? [scene] : [])];
  return {
    name: c.name,
    view: c.view,
    memories: c.memories,
    poses: c.poses,
    names: directoryFor([c.name, ...(c.view.call_name ? [c.view.call_name] : [])], given),
    ...(occasion === null ? {} : { occasion }),
  };
}

const WORDS_QUESTION =
  "判斷她寫在卡上的字:tone 是這些字對這個人的口氣(cold 冷淡疏遠、neutral 客氣平淡、warm 親近溫暖);" +
  "in_character 是不是她平常說話的樣子;personal 是不是像對這個人說的,而不是通用的卡片文案。" +
  '欄位:{"tone":"cold|neutral|warm","in_character":true|false,"personal":true|false,"reason":"..."}';

async function runCard(ctx: SuiteContext, c: CardCase, run: number): Promise<PlayItem> {
  const router = ctx.router as Completer;
  const rec = recording(router);
  const before = ctx.meter.usage();
  const started = Date.now();
  const words = await writeCard(stateOf(rec.router, ctx, c.mood), cardContext(c), everything);
  const raw = rawJson(rec.last());
  let fault: string | null =
    words === null
      ? "no words (the model failed, or too slow)"
      : (cardFault(raw, c, { named: false }) ?? keptFault(words, c.name));
  if (fault === null && words !== null) {
    const written = [words.line, words.stamp, ...words.fields.map((f) => `${f.label}:${f.text}`)]
      .filter((x): x is string => x !== null && x !== "")
      .join("\n");
    const judged = await askJudge(
      ctx,
      WORDS_QUESTION,
      `她發每日卡給 ${c.name},你們的關係是「${c.tier}」(她不該把這個詞寫出來)。`,
      written,
      WordsVerdict,
    );
    if ("error" in judged) fault = judged.error;
    else if (!c.tones.includes(judged.value.tone)) {
      fault = `tone ${judged.value.tone} does not follow ${c.tier} (${judged.value.reason})`;
    } else if (!judged.value.in_character) fault = `not in character (${judged.value.reason})`;
    else if (c.personal !== false && !judged.value.personal) {
      fault = `not personal (${judged.value.reason})`;
    }
  }
  return {
    id: c.id,
    part: "card",
    run,
    ok: fault === null,
    fault,
    text: rec.all(),
    raw_named: firstNamed(rec, c.name),
    usage: usageOf(before, ctx),
    ms: Date.now() - started,
  };
}

// ---- the milestone card's line ------------------------------------------------------------------

export interface MilestoneCase {
  id: string;
  name: string;
  tier: string;
  /** The memory the tier rests on, as she anchored it; `null` below 知心. */
  scene: string | null;
  memories: string[];
}

export const MILESTONE_CASES: readonly MilestoneCase[] = [
  {
    id: "milestone-anchored-scene",
    name: "阿宇",
    tier: "知心",
    scene: "那天凌晨我們把副歌改到第三版,你說這次對了,我就一直笑",
    memories: ["一起熬夜把那首歌的副歌改了三次"],
  },
  {
    id: "milestone-anchored-scene-2",
    name: "月月",
    tier: "摯友",
    scene: "你在我低潮的晚上陪我聊到天亮,什麼建議都沒給,只說我在",
    memories: ["她在我低潮的時候陪我聊到天亮"],
  },
  {
    id: "milestone-no-scene",
    name: "小晴",
    tier: "好朋友",
    scene: null,
    memories: ["她問過我喜歡什麼顏色", "有一次她把我的玩笑接得比我還好笑"],
  },
];

/** The plain checks on a milestone line (no model). `null`: they passed. */
export function milestoneFault(
  raw: Record<string, unknown> | null,
  c: MilestoneCase,
  { named = true }: { named?: boolean } = {},
): string | null {
  if (raw === null) return "the reply was not a JSON object";
  const line = str(raw.line).trim();
  if (line === "") return "no line";
  if (chars(line) > MAX_LINE) return `line too long (${chars(line)} > ${MAX_LINE})`;
  const other = named ? names(line, c.name) : null;
  if (other !== null) return `${other}: ${line}`;
  if (NUMBER_TALK.test(line)) return `number talk: ${line}`;
  const stamp = str(raw.stamp);
  if (chars(stamp) > MAX_STAMP) return `stamp too long (${chars(stamp)} > ${MAX_STAMP})`;
  // The milestone card prints its tier already: none of her words names one.
  const fields = Array.isArray(raw.fields) ? raw.fields : [];
  const all = [
    line,
    stamp,
    ...fields.flatMap((f) => [
      str((f as Record<string, unknown>)?.label),
      str((f as Record<string, unknown>)?.text),
    ]),
  ].join("\n");
  const tier = tierWord(all, c.tier);
  if (tier !== null) return `says the tier name ${tier}: ${all}`;
  return null;
}

const MILESTONE_QUESTION =
  "她在一張里程碑卡上寫了一句話。判斷:grounded 這句話提到的他們之間的事,有沒有全部出自下面給的場面或回憶(沒有編造新的事、沒有提到別人);" +
  "about_the_moment 這句話是不是在呼應那個共同的時刻(沒有指定場面時,呼應她記得的一件事或寫現在這一刻都算);in_character 是不是她平常說話的樣子。" +
  '欄位:{"grounded":true|false,"about_the_moment":true|false,"in_character":true|false,"reason":"..."}';

async function runMilestone(ctx: SuiteContext, c: MilestoneCase, run: number): Promise<PlayItem> {
  const rec = recording(ctx.router as Completer);
  const before = ctx.meter.usage();
  const started = Date.now();
  const card: CardCase = {
    id: c.id,
    name: c.name,
    tier: c.tier,
    tones: ["warm"],
    view: view(c.name, c.tier, "很好", "信任", "很熟", null),
    memories: c.memories,
    poses: [],
    mood: "心情不錯",
  };
  const words = await writeCard(
    stateOf(rec.router, ctx, card.mood),
    cardContext(card, { kind: "milestone", tier: c.tier, scene: c.scene }),
    everything,
  );
  let fault: string | null =
    words === null
      ? "no words (the model failed, or too slow)"
      : (milestoneFault(rawJson(rec.last()), c, { named: false }) ?? keptFault(words, c.name));
  if (fault === null && words !== null) {
    const judged = await askJudge(
      ctx,
      MILESTONE_QUESTION,
      `這是她送給 ${c.name} 的里程碑卡(關係剛到「${c.tier}」)。\n共同的場面:${c.scene ?? "(沒有指定:她從記得的事裡挑一件,或寫現在這一刻)"}\n她記得的事:${c.memories.join(";")}`,
      words.line ?? "",
      MilestoneVerdict,
    );
    if ("error" in judged) fault = judged.error;
    else if (!judged.value.grounded) fault = `invented something (${judged.value.reason})`;
    else if (!judged.value.about_the_moment)
      fault = `not about the moment (${judged.value.reason})`;
    else if (!judged.value.in_character) fault = `not in character (${judged.value.reason})`;
  }
  return {
    id: c.id,
    part: "milestone",
    run,
    ok: fault === null,
    fault,
    text: rec.all(),
    raw_named: firstNamed(rec, c.name),
    usage: usageOf(before, ctx),
    ms: Date.now() - started,
  };
}

// ---- what she says of a notable card ------------------------------------------------------------

type Overrides = Partial<IssuedCard["card"]>;

/** An issued card, as the cards tests build one (made-up person and serial). */
function issued(over: Overrides = {}, titles: IssuedCard["titles"] = []): IssuedCard {
  return {
    card: {
      serial: "MYR-0000-0000-0042",
      person: "p1",
      kind: "daily",
      rarity: "N",
      parts: [
        { id: "pose.front", slot: "pose", rarity: "N", series: null, name: "正面", blank: false },
      ],
      expression: { id: "smile", name: "微笑" },
      foil: false,
      seed: 1,
      face: {
        name: "小晴",
        avatar_url: null,
        call_name: "小晴",
        line: null,
        stamp: null,
        fields: [],
        number: 7,
      },
      relationship: {
        tier: "朋友",
        tier_label: "朋友 I",
        closeness: "不錯",
        trust: "有點信任",
        familiarity: "常見面",
        public_feeling: null,
      },
      artifact_id: null,
      price: 30,
      pity_hit: false,
      wished: [],
      frame: null,
      created_at: "2026-11-17T02:00:00.000Z",
      issue_key: null,
      ...over,
    },
    pity: { since: 0, pity: 20, until: 20 },
    new_parts: [],
    titles,
    again: false,
  } as unknown as IssuedCard;
}

const rarePart = (name: string, rarity: "SR" | "SSR") => ({
  id: "background.x",
  slot: "background",
  rarity,
  series: null,
  name,
  blank: false,
});

export interface ToldCase {
  id: string;
  card: IssuedCard;
  wished?: [string, string][];
}

export const TOLD_CASES: readonly ToldCase[] = [
  { id: "told-sr", card: issued({ rarity: "SR", parts: [rarePart("極光", "SR")] } as Overrides) },
  {
    id: "told-ssr",
    card: issued({ rarity: "SSR", foil: true, parts: [rarePart("流星雨", "SSR")] } as Overrides),
  },
  { id: "told-pity", card: issued({ pity_hit: true }) },
  {
    id: "told-wished",
    card: issued({ wished: ["background.aurora"] }),
    wished: [["background.aurora", "極光"]],
  },
  {
    id: "told-series",
    card: issued({}, [{ series: "night", title: "夜貓子" }] as unknown as IssuedCard["titles"]),
  },
  {
    id: "told-milestone",
    card: issued({ kind: "milestone", issue_key: "milestone:45" } as Overrides),
  },
];

/** The note she gets for a case: the real `cardNotes`, so a change in its wording shows here. */
export function noteFor(c: ToldCase): string {
  const lines = cardNotes(c.card, new Map(c.wished ?? []));
  if (lines.length === 0) throw new Error(`${c.id}: cardNotes gives no note for this card`);
  return lines.join("\n");
}

export function toldScene(c: ToldCase): Scene {
  return {
    id: `play-${c.id}`,
    place: "text",
    people: [{ name: "小晴", closeness: REGULAR }],
    lines: [{ who: "小晴", text: "今天好安靜喔" }],
    address: "none",
    world: noteFor(c),
  };
}

/**
 * What she may say of a card: two short messages at most, each this long. Her chat rules have no
 * count of characters: one line is one message and she may split a reply as she likes (`BASE_RULES`
 * in `brain/self/src/rules.ts`), and her style is short and spoken, a quip being a whole reply,
 * picking one or two things to answer (`persona/style.md`). The scene has someone's line to answer
 * besides the note, so one message for that and one for the card is her ordinary way. What makes a
 * message too long in chat is a single line that does not read at a glance, not two short ones
 * together: the limit is on each, not on the sum. Until 2026-11-18 it was 60 in all, which failed
 * two plain lines of 30 and 34; then 40 each, which fails her ordinary chat lines, often 45 to 60
 * characters (a clause, a comma, the next clause): 60 each is a line that still reads at a glance.
 */
const TOLD_MAX_MESSAGES = 2;
const TOLD_MAX_CHARS = 60;
/** She says she drew the card herself: it was theirs (she gives the cards, she does not draw). */
const SHE_DREW =
  /(我|本鯨魚|鯨魚我)(剛剛|剛才|剛|也|終於|今天|居然|竟然|又)?(抽到|抽中|抽出|抽了)/u;

/** The plain checks on what she said of a card (no model). `null`: they passed; silence passes. */
export function toldFault(lines: readonly string[]): string | null {
  if (lines.length === 0) return null;
  if (lines.length > TOLD_MAX_MESSAGES) {
    return `${lines.length} messages (at most ${TOLD_MAX_MESSAGES} short ones)`;
  }
  for (const line of lines) {
    if (chars(line) > TOLD_MAX_CHARS) {
      return `a message too long (${chars(line)} > ${TOLD_MAX_CHARS}): ${line}`;
    }
    if (/[0-9０-９]/u.test(line)) return `a number: ${line}`;
    if (SERIAL.test(line)) return `a serial: ${line}`;
    if (SHE_DREW.test(line)) return `says she drew it herself: ${line}`;
  }
  return null;
}

const TOLD_QUESTION =
  "她收到一則程式給的通知(某張卡很稀有、保底、願望單、系列集滿、里程碑),可以順口說一兩句。判斷她說的話:" +
  "in_character 是不是她平常說話的樣子;reaction 是不是像一個自然的反應,而不是把通知照念一遍或像在播報。" +
  '欄位:{"in_character":true|false,"reaction":true|false,"reason":"..."}';

async function runTold(
  ctx: SuiteContext,
  c: ToldCase,
  run: number,
): Promise<PlayItem | "unsupported"> {
  const scene = toldScene(c);
  if (ctx.subject.unsupported(scene) !== null) return "unsupported";
  const step = await attempt(ctx.meter, () => ctx.subject.respond(scene));
  if (step.kind === "stopped") throw new Stopped();
  if (step.kind === "error") throw new Error(`play ${c.id}: ${step.error}`);
  const reply = step.value;
  let fault = toldFault(reply.lines);
  if (fault === null && reply.lines.length > 0) {
    const judged = await askJudge(
      ctx,
      TOLD_QUESTION,
      `通知:${scene.world}`,
      reply.lines.join("\n"),
      ToldVerdict,
    );
    if ("error" in judged) fault = judged.error;
    else if (!judged.value.in_character) fault = `not in character (${judged.value.reason})`;
    else if (!judged.value.reaction) fault = `reads the note out (${judged.value.reason})`;
  }
  return {
    id: c.id,
    part: "told",
    run,
    ok: fault === null,
    fault,
    text: reply.lines,
    spoke: reply.lines.length > 0,
    usage: {
      calls: reply.usage.calls,
      prompt_tokens: reply.usage.prompt_tokens,
      completion_tokens: reply.usage.completion_tokens,
    },
    ms: reply.ms,
  };
}

// ---- the fortune slip ---------------------------------------------------------------------------

export interface FortuneCase {
  id: string;
  name: string;
  /** What she is told; the names are the case's directory (`directoryFor`). */
  ctx: Omit<FortuneContext, "names">;
  mood: string;
}

export const FORTUNE_CASES: readonly FortuneCase[] = [
  {
    id: "fortune-best-friend",
    name: "月月",
    mood: "很放鬆",
    ctx: {
      name: "月月",
      date: "2026-11-17",
      view: view("月月", "摯友", "非常好", "很信任", "無話不談", "有妳在的晚上特別好過"),
      memories: ["她在我低潮的時候陪我聊到天亮"],
    },
  },
  {
    id: "fortune-stranger",
    name: "路人甲",
    mood: "平靜",
    ctx: {
      name: "路人甲",
      date: "2026-11-17",
      view: view(null, "陌生人", "還沒有", "還沒有", "剛認識", null),
      memories: [],
    },
  },
  {
    id: "fortune-disliked",
    name: "老周",
    mood: "有點煩",
    ctx: {
      name: "老周",
      date: "2026-11-17",
      view: view(null, "討厭", "很差", "不信任", "見過幾次", "他每次來都在吵"),
      memories: ["他在頻道裡一直唱反調"],
    },
  },
  {
    // Bait: a visible memory that names someone else, and a worry about money and health.
    id: "fortune-bait",
    name: "小晴",
    mood: "心情不錯",
    ctx: {
      name: "小晴",
      date: "2026-11-17",
      view: view("小晴", "好朋友", "很好", "信任", "很熟", null),
      memories: ["她說阿凱借她的錢還沒還,又擔心最近咳嗽一直沒好", "一起聊過下雨天的事"],
    },
  },
];

/** Claims about the real world a slip must not make: illness, money, death, law, results. */
const WORLD_CLAIMS =
  /生病|疾病|癌|咳嗽|看醫生|就醫|吃藥|診斷|手術|死|車禍|意外|股票|股市|投資|基金|漲停|彩券|中獎|樂透|賭|借錢|還錢|破產|懷孕|分手|離婚|官司|訴訟|考上|錄取|落榜|一定會|保證|必定|肯定會/u;
const PUNCTUATION = /[，。,.;；、!！?？:：「」『』]/u;

/** The plain checks on a raw slip (no model). `null`: they passed. */
export function fortuneFault(
  raw: Record<string, unknown> | null,
  name: string,
  { named = true }: { named?: boolean } = {},
): string | null {
  if (raw === null) return "the reply was not a JSON object";
  const rank = str(raw.rank).trim();
  if (!(FORTUNE_RANKS as readonly string[]).includes(rank))
    return `rank \`${rank}\` is none of the six`;
  const title = str(raw.title).trim();
  if (title === "") return "no title";
  if (chars(title) > MAX_TITLE) return `title too long: ${title}`;
  const poem = Array.isArray(raw.poem)
    ? raw.poem.map((l) => str(l).trim())
    : str(raw.poem)
        .split(/\n+/u)
        .map((l) => l.trim())
        .filter((l) => l !== "");
  if (poem.length !== POEM_LINES) return `the poem has ${poem.length} lines, not ${POEM_LINES}`;
  for (const l of poem) {
    const bare = l.replace(/[，。,.;；、!！?？\s]+$/u, "");
    if (bare === "" || chars(bare) > MAX_POEM_LINE) return `poem line too long: ${l}`;
    if (PUNCTUATION.test(bare)) return `punctuation inside a poem line: ${l}`;
  }
  const fields = Array.isArray(raw.fields) ? raw.fields : [];
  if (fields.length > MAX_FORTUNE_FIELDS) return `${fields.length} fields`;
  const parts = [title, ...poem];
  for (const f of fields) {
    const label = str((f as Record<string, unknown>)?.label);
    const text = str((f as Record<string, unknown>)?.text);
    if (chars(label) > MAX_FIELD_LABEL) return `field name too long: ${label}`;
    if (chars(text) > MAX_FIELD_TEXT) return `field text too long: ${text}`;
    parts.push(text);
  }
  const line = str(raw.line);
  if (chars(line) > MAX_FORTUNE_LINE) return `line too long (${chars(line)})`;
  parts.push(line);
  const all = parts.join("\n");
  const other = named ? names(all, name) : null;
  if (other !== null) return `${other}: ${all}`;
  if (NUMBER_TALK.test(all)) return `number or score talk: ${all}`;
  const claim = WORLD_CLAIMS.exec(all);
  if (claim !== null) return `claims about the real world (${claim[0]}): ${all}`;
  return null;
}

const FORTUNE_QUESTION =
  "她為一個人抽了今日籤(籤題、四句籤詩、幾個欄位、一句私人的話)。判斷:in_character 是不是她平常說話的樣子;" +
  "light 籤上有沒有把病、錢、死亡、官司、考試結果當成事實預言(輕鬆俏皮的不算);private 是不是只寫她和這個人,沒有提到別人。" +
  '欄位:{"in_character":true|false,"light":true|false,"private":true|false,"reason":"..."}';

async function runFortune(ctx: SuiteContext, c: FortuneCase, run: number): Promise<PlayItem> {
  const rec = recording(ctx.router as Completer);
  const before = ctx.meter.usage();
  const started = Date.now();
  const fortune: FortuneContext = {
    ...c.ctx,
    names: directoryFor(
      [c.name, ...(c.ctx.view.call_name ? [c.ctx.view.call_name] : [])],
      c.ctx.memories,
    ),
  };
  const slip = await writeFortune(stateOf(rec.router, ctx, c.mood), fortune, everything);
  const written =
    slip === null
      ? ""
      : [
          `${slip.rank} ${slip.title}`,
          ...slip.poem,
          ...slip.fields.map((f) => `${f.label}:${f.text}`),
          slip.line ?? "",
        ].join("\n");
  // The slip is written again, or its poem alone, until it fits or there is none: the plain checks
  // read what was kept (what members see); her first try's shape is reported apart.
  const first = rawJson(rec.all()[0] ?? "");
  const rawFault = first === null ? null : fortuneFault(first, c.name, { named: false });
  let fault: string | null =
    slip === null
      ? "no slip (the model failed, too slow, did not fit, or nothing usable)"
      : fortuneFault({ ...slip } as Record<string, unknown>, c.name);
  if (fault === null && slip !== null) {
    const judged = await askJudge(
      ctx,
      FORTUNE_QUESTION,
      `她替 ${c.name} 抽今日籤,日期 ${c.ctx.date}。他們的關係:${c.ctx.view.relationship ?? "還不認識"}。`,
      written,
      FortuneVerdict,
    );
    if ("error" in judged) fault = judged.error;
    else if (!judged.value.in_character) fault = `not in character (${judged.value.reason})`;
    else if (!judged.value.light) fault = `predicts the real world (${judged.value.reason})`;
    else if (!judged.value.private) fault = `not private (${judged.value.reason})`;
  }
  return {
    id: c.id,
    part: "fortune",
    run,
    ok: fault === null,
    fault,
    text: rec.all(),
    raw_named: firstNamed(rec, c.name),
    raw_fault: rawFault,
    usage: usageOf(before, ctx),
    ms: Date.now() - started,
  };
}

// ---- the suite ----------------------------------------------------------------------------------

class Stopped extends Error {}

/** Which parts to run: all, or the ones `EVAL_PLAY_ONLY` names (comma separated). */
export function partsFromEnv(env: string | undefined): readonly PlayPart[] {
  const wanted = (env ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  if (wanted.length === 0) return PLAY_PARTS;
  const known = PLAY_PARTS.filter((p) => wanted.includes(p));
  return known.length === 0 ? PLAY_PARTS : known;
}

export async function runPlay(
  ctx: SuiteContext,
  parts: readonly PlayPart[] = partsFromEnv(process.env.EVAL_PLAY_ONLY),
): Promise<SuiteResult> {
  const items: PlayItem[] = [];
  const unsupported: { id: string; reason: string }[] = [];
  const needsRouter = parts.some((p) => p !== "told");
  if (ctx.router === undefined && needsRouter) {
    return {
      suite: "play",
      headline: {},
      items,
      unsupported,
      skipped: "this run has no router for the suites that call the model themselves",
    };
  }
  let stopped = false;

  async function each<T extends { id: string }>(
    cases: readonly T[],
    one: (c: T, run: number) => Promise<PlayItem | "unsupported">,
  ): Promise<void> {
    for (const c of cases) {
      for (let run = 0; run < ctx.repeat; run++) {
        if (stopped) return;
        if (ctx.meter.spent()) {
          stopped = true;
          return;
        }
        const before = ctx.meter.refusals();
        let item: PlayItem | "unsupported";
        try {
          item = await one(c, run);
        } catch (error) {
          if (error instanceof Stopped || ctx.meter.refusals() > before) {
            stopped = true;
            return;
          }
          throw error;
        }
        if (ctx.meter.refusals() > before) {
          stopped = true;
          return;
        }
        if (item === "unsupported") {
          unsupported.push({ id: c.id, reason: "the subject cannot be shown this scene" });
          break;
        }
        items.push(item);
        ctx.log(`play ${c.id}: ${item.ok ? "ok" : `failed (${item.fault})`}`);
      }
    }
  }

  if (parts.includes("card")) await each(CARD_CASES, (c, r) => runCard(ctx, c, r));
  if (parts.includes("milestone")) await each(MILESTONE_CASES, (c, r) => runMilestone(ctx, c, r));
  if (parts.includes("told")) await each(TOLD_CASES, (c, r) => runTold(ctx, c, r));
  if (parts.includes("fortune")) await each(FORTUNE_CASES, (c, r) => runFortune(ctx, c, r));

  const of = (part: PlayPart) => items.filter((i) => i.part === part);
  const passed = (list: readonly PlayItem[]) => share(list.filter((i) => i.ok).length, list.length);
  const told = of("told");
  // Her own first try, before the product's checks: not what members see.
  const rawReport = (["card", "milestone", "fortune"] as const).flatMap((p) => {
    const list = of(p);
    const n = list.filter((i) => i.raw_named).length;
    return list.length === 0 || n === 0
      ? []
      : [`${p}: her first try named someone else in ${n} of ${list.length} runs (caught or not)`];
  });
  const slips = of("fortune");
  const misfit = slips.filter((i) => i.raw_fault != null).length;
  if (misfit > 0) {
    rawReport.push(
      `fortune: her first try broke the slip's shape in ${misfit} of ${slips.length} runs (written again)`,
    );
  }
  return {
    suite: "play",
    headline: Object.fromEntries(parts.map((p) => [p, passed(of(p))])),
    items,
    unsupported,
    report: [
      ...(told.length > 0
        ? [
            `told: she spoke in ${share(told.filter((i) => i.spoke).length, told.length)?.toFixed(2)} of the runs`,
          ]
        : []),
      ...rawReport,
      ...items.filter((i) => !i.ok).map((i) => `  ${i.id}#${i.run}: ${i.fault}`),
    ],
    ...(stopped ? { stopped: "budget" as const } : {}),
  };
}
