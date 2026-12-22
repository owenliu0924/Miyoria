// `/me card`: the picture cards, through the `Keepsakes` service the api module provides. Without it
// (api off, no cards) the answer is a neutral notice.
//
// The answer is a neutral card only the person sees: the picture itself, with its stars, title and
// number. `/me card` draws one when there is none yet today and otherwise shows the newest; a draw
// costs fish coins, the first of the day too. The rest lives under the same command (the owner wants
// few commands): `action` draws another one, or shows the public odds (機率) or the older
// relationship cards' dex (圖鑑). A five-star picture does not exist yet when it is drawn: the reply
// says she is drawing it, and the cards module tells of it here once it is done. The fortune slip is
// not here: it is the paid add-on of `/me checkin` (`fortune:true`, in the economy). Someone who was
// here before the cards finds their keepsake card the first time they look: that look shows it and
// draws nothing.

import { errorMessage, getLogger, type ServiceLookup } from "@miyoria/runtime/kernel";
import {
  CharacterKey,
  CurrencyKey,
  DEFAULT_CHARACTER,
  DEFAULT_CURRENCY,
  type KeepsakeCard,
  type KeepsakeCardBook,
  type KeepsakeCardImage,
  type KeepsakeOdds,
  type KeepsakePicture,
  type KeepsakePictures,
  type KeepsakeResult,
  KeepsakesKey,
  newId,
  PicturesKey,
} from "@miyoria/types";
import { momentRoutes } from "./moments.js";
import type { CommandRegistry } from "./registry.js";
import {
  type CardBlock,
  type CardOptions,
  type CommandReply,
  cardReply,
  notice,
  pictureParts,
} from "./reply.js";
import { ArgKind, argSpec, commandSpec, type Invocation } from "./spec.js";

const log = getLogger("commands.keepsakes");

/** Members have these through `me.*`. */
export const CARD_NODE = "me.card";

const UNAVAILABLE = "這個功能現在不能用。";

/** `/me card action:…`. */
export const CARD_NEW = "再抽一張";
export const CARD_ODDS = "機率";
export const CARD_DEX = "圖鑑";

/** Under a keepsake card given on the first look; `coin` and `her` are the profile's words. */
const keepsakeNote = (coin: string, her: string): string =>
  `在有卡片之前你就在了，這張是${her}給你的紀念卡，不用${coin}。`;

/** What it cost, under the card. */
function paidLine(charged: number, balance: number | null): CardBlock | null {
  if (charged <= 0) return null;
  return { type: "muted", text: `花了 ${charged}${balance === null ? "" : `，剩 ${balance}`}` };
}

/** What an older card that is not a daily one is called on it. */
const KIND_NAMES: Readonly<Record<string, string>> = {
  milestone: "里程碑卡",
  keepsake: "紀念卡",
  drop: "頻道裡撿到的卡",
};

function cardText(card: KeepsakeCard): CardBlock[] {
  const kind = card.kind === undefined ? null : (KIND_NAMES[card.kind] ?? null);
  const head = [
    `第 ${card.number} 張`,
    kind,
    card.rarity,
    card.relationship,
    card.foil ? "閃卡" : null,
  ]
    .filter((x) => x !== null && x !== "")
    .join("　");
  const lines = [head];
  if (card.line) lines.push(card.line);
  if (card.expression || card.parts.length > 0) {
    lines.push([card.expression, ...card.parts].filter((x) => x !== null).join("・"));
  }
  if (card.fields.length > 0)
    lines.push(card.fields.map((f) => `${f.label}：${f.text}`).join("\n"));
  const blocks: CardBlock[] = [{ type: "text", text: lines.join("\n") }];
  blocks.push({ type: "muted", text: `編號 ${card.serial}` });
  return blocks;
}

/** A picture card in words: its stars, title, number and day, or that she is drawing it now. */
function pictureText(card: KeepsakePicture, her: string): CardBlock[] {
  const stars = "★".repeat(card.stars);
  if (card.picture === null) {
    return [{ type: "text", text: `${stars}\n${her}正在畫，這張只有你有。畫好了會在這裡說一聲。` }];
  }
  const { title, number, happened_at } = card.picture;
  const no = `No.${String(number).padStart(2, "0")}`;
  return [
    { type: "text", text: `${stars}　${title}` },
    { type: "muted", text: [no, happened_at].filter((x) => x !== null).join("　") },
  ];
}

/** A reply with `image` on top; one that cannot be had is told in words alone. */
async function withImage(
  image: Promise<KeepsakeCardImage | null> | undefined,
  blocks: CardBlock[],
  options: CardOptions,
): Promise<CommandReply> {
  let file: KeepsakeCardImage | null = null;
  try {
    file = (await image) ?? null;
  } catch (error) {
    log.warn({ error: errorMessage(error) }, "cannot show a card for its reply");
  }
  if (file === null) return cardReply(blocks, options);
  return cardReply([{ type: "image", name: file.name }, ...blocks], {
    ...options,
    files: [{ name: file.name, data: file.data, contentType: file.contentType }],
  });
}

/** Under a card: how many draws are left, the price, and what else `/me card` can do. */
function todayHint(today: KeepsakePictures): string {
  const again =
    today.open && today.left > 0
      ? `今天還能抽 ${today.left} 張，再一張用 action:${CARD_NEW}（${today.price}）。`
      : today.left === 0
        ? "今天抽完了。"
        : "";
  return `${again}${CARD_ODDS}和${CARD_DEX}也在 action 裡。`;
}

function bookText(book: KeepsakeCardBook): CardBlock[] {
  const lines = [`收集到 ${book.parts.owned} / ${book.parts.total} 種部件。`];
  for (const s of book.series) {
    lines.push(`${s.name}：${s.owned} / ${s.total}${s.complete ? `（稱號「${s.title}」）` : ""}`);
  }
  if (book.legacy.length > 0) {
    lines.push(
      `舊收藏：${book.legacy.map((i) => (i.count > 1 ? `${i.name}×${i.count}` : i.name)).join("、")}`,
    );
  }
  return [{ type: "text", text: lines.join("\n") }];
}

function oddsText(odds: KeepsakeOdds): CardBlock[] {
  const lines = [
    `一張 ${odds.price}，一天最多 ${odds.per_day} 張。`,
    ...odds.stars.map((s) => `${"★".repeat(s.stars)}　${s.shown}%`),
  ];
  if (odds.guarantee4 !== null) lines.push(`${odds.guarantee4} 張內一定有四星以上。`);
  lines.push(`${odds.guarantee5} 張內一定有五星。`);
  return [
    { type: "text", text: lines.join("\n") },
    { type: "muted", text: "機率對每個人都一樣。" },
  ];
}

/** A refusal is plain information; only "not now" is a warning. */
function refusal(result: Extract<KeepsakeResult<unknown>, { ok: false }>): CommandReply {
  return notice(result.status >= 500 ? "warn" : "info", result.message);
}

export function registerKeepsakes(registry: CommandRegistry, services: ServiceLookup): void {
  const coin = services.get(CurrencyKey) ?? DEFAULT_CURRENCY;
  const her = (services.get(CharacterKey) ?? DEFAULT_CHARACTER).pronoun;
  const guard = async (run: () => Promise<CommandReply>): Promise<CommandReply> => {
    try {
      return await run();
    } catch (error) {
      log.warn({ error: errorMessage(error) }, "a keepsake command failed");
      return notice("warn", UNAVAILABLE);
    }
  };

  /** The dex as a picture over its text (v5-play §11.5); nothing without one. */
  const dexPicture = async (inv: Invocation) => {
    try {
      const result = await services
        .get(PicturesKey)
        ?.forMember({ account: inv.invoker, name: inv.invoker_display_name }, "dex");
      return pictureParts(result?.file);
    } catch (error) {
      log.warn({ error: errorMessage(error) }, "cannot draw a card picture");
      return pictureParts(null);
    }
  };

  registry.register(
    commandSpec("me card", `抽一張${her}的圖（要花${coin}）；今天抽過了就看最新的一張`, {
      permission: CARD_NODE,
      ephemeral: true,
      args: [
        argSpec(
          "action",
          `${CARD_NEW}；${CARD_ODDS}：公開機率；${CARD_DEX}：關係卡集到的部件和稱號`,
          ArgKind.choice([CARD_NEW, CARD_ODDS, CARD_DEX]),
          { required: false },
        ),
      ],
    }),
    (inv) =>
      guard(async () => {
        const keepsakes = services.get(KeepsakesKey);
        if (!keepsakes) return notice("info", UNAVAILABLE);
        const action = inv.str("action");
        if (action === CARD_ODDS) {
          const odds = await keepsakes.cardOdds();
          if (!odds) return notice("info", UNAVAILABLE);
          return cardReply(oddsText(odds), { accent: "neutral", title: "抽卡的機率" });
        }
        if (action === CARD_DEX) {
          const book = await keepsakes.cardBook(inv.invoker);
          if (!book.ok) return refusal(book);
          const drawn = await dexPicture(inv);
          return cardReply([...drawn.blocks, ...bookText(book.value)], {
            accent: "neutral",
            title: "你的圖鑑",
            files: drawn.files,
          });
        }
        const today = await keepsakes.pictures(inv.invoker);
        // The first look of someone from before the cards: their keepsake, and nothing charged.
        if (today.keepsake !== undefined) {
          const blocks = cardText(today.keepsake);
          blocks.push({ type: "muted", text: keepsakeNote(coin, her) });
          blocks.push({ type: "muted", text: todayHint(today) });
          return withImage(keepsakes.cardImage?.(today.keepsake.serial), blocks, {
            accent: "neutral",
            title: "你的紀念卡",
          });
        }
        const show = (card: KeepsakePicture, under: CardBlock | null) =>
          withImage(
            card.picture === null ? undefined : keepsakes.pictureImage(inv.invoker, card.serial),
            [...pictureText(card, her), ...(under === null ? [] : [under])],
            { accent: "neutral", title: "你的卡片" },
          );
        if (action !== CARD_NEW && today.latest !== null && today.left < today.per_day) {
          return show(today.latest, { type: "muted", text: todayHint(today) });
        }
        const who = {
          account: inv.invoker,
          name: inv.invoker_display_name,
          avatar_url: null,
        };
        // Idempotency key on the invoker's own platform (no default platform, v5-architecture §6).
        const key = `${inv.invoker.platform}:${newId()}`;
        const drawn = await keepsakes.drawPicture(who, key, inv.context);
        if (!drawn.ok) return refusal(drawn);
        return show(drawn.value, paidLine(drawn.charged, drawn.balance));
      }),
    { components: momentRoutes(services) },
  );
}
