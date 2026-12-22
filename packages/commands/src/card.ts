// `/card`: the picture cards, through the `Keepsakes` service the api module provides. Without it
// (api off, no cards) the answer is a neutral notice.
//
// The answer is a neutral card only the person sees: their newest picture, with its stars, title and
// number, one button that draws another, the public odds, and the way to the rest on the site.
// Looking never costs anything: coins go only by a press of the button that says the price. The
// button carries that price and the key of its draw, so a second press of the same one gives the
// same card, and one whose price has changed since draws nothing. A five-star picture does not exist
// yet when it is drawn: the reply says she is drawing it, and the cards module tells of it where it
// was asked for once it is done. Someone who was here before the cards finds their keepsake card the
// first time they look.

import { errorMessage, getLogger, type ServiceLookup } from "@miyoria/runtime/kernel";
import {
  CharacterKey,
  CurrencyKey,
  DEFAULT_CHARACTER,
  DEFAULT_CURRENCY,
  type KeepsakeCard,
  type KeepsakeCardImage,
  type KeepsakeOdds,
  type KeepsakePicture,
  type KeepsakePictures,
  type Keepsakes,
  KeepsakesKey,
  newId,
} from "@miyoria/types";
import {
  type AnyComponentRoute,
  type ComponentInvocation,
  ComponentResult,
  componentId,
  defineRoute,
  intParam,
} from "./components.js";
import { momentRoutes } from "./moments.js";
import type { CommandRegistry } from "./registry.js";
import { type CardBlock, type CommandReply, cardReply, notice, pictureParts } from "./reply.js";
import { SITE, siteLinks } from "./site.js";
import { commandSpec, type Invocation } from "./spec.js";

const log = getLogger("commands.card");

/** Members have these through `me.*`. */
const CARD_NODE = "me.card";
const ROUTES = { draw: "card:draw", odds: "card:odds" } as const;

const UNAVAILABLE = "這個功能現在不能用。";
/** The same words as the page and a refused draw. */
const PAUSED = "抽卡暫停中,之後會再開";
const PRICE_CHANGED = "價格剛剛改了，這次沒有抽。";

/** What a draw button carries: the price it shows, and the key of its draw. */
interface DrawPress {
  price: number;
  key: string;
}

function drawPress(params: readonly string[]): DrawPress | null {
  const price = intParam(params[0]);
  const key = params[1];
  if (params.length !== 2 || price === null || !key || !/^\w{1,64}$/.test(key)) return null;
  return { price, key };
}

/** The keepsake card in words; `coin` and `her` are the profile's. */
function keepsakeText(card: KeepsakeCard, coin: string, her: string): CardBlock[] {
  const head = [
    `第 ${card.number} 張`,
    "紀念卡",
    card.rarity,
    card.relationship,
    card.foil ? "閃卡" : null,
  ];
  const lines = [head.filter((x) => x !== null && x !== "").join("　")];
  if (card.line) lines.push(card.line);
  if (card.expression || card.parts.length > 0) {
    lines.push([card.expression, ...card.parts].filter((x) => x !== null).join("・"));
  }
  if (card.fields.length > 0) {
    lines.push(card.fields.map((f) => `${f.label}：${f.text}`).join("\n"));
  }
  return [
    { type: "text", text: lines.join("\n") },
    { type: "muted", text: `編號 ${card.serial}` },
    { type: "muted", text: `在有卡片之前你就在了，這張是${her}給你的紀念卡，不用${coin}。` },
  ];
}

/** A picture card in words: its stars, title, number and day, or that she is drawing it now (`paused`: later). */
function pictureText(card: KeepsakePicture, her: string, paused: boolean): CardBlock[] {
  const stars = "★".repeat(card.stars);
  if (card.picture === null) {
    const when = paused ? `等${her}能畫的時候就會畫` : `${her}正在畫`;
    return [{ type: "text", text: `${stars}\n${when}，這張只有你有。畫好了會在這裡說一聲。` }];
  }
  const { title, number, happened_at } = card.picture;
  const no = `No.${String(number).padStart(2, "0")}`;
  return [
    { type: "text", text: `${stars}　${title}` },
    { type: "muted", text: [no, happened_at].filter((x) => x !== null).join("　") },
  ];
}

function oddsText(odds: KeepsakeOdds): CardBlock[] {
  const lines = [
    `一張 ${odds.price}${odds.per_day === null ? "" : `，一天最多 ${odds.per_day} 張`}。`,
    ...odds.stars.map((s) => `${"★".repeat(s.stars)}　${s.shown}%`),
  ];
  if (odds.guarantee4 !== null) lines.push(`${odds.guarantee4} 張內一定有四星以上。`);
  lines.push(`${odds.guarantee5} 張內一定有五星。`);
  return [
    { type: "text", text: lines.join("\n") },
    { type: "muted", text: "機率對每個人都一樣。" },
  ];
}

/** Why nothing can be drawn now, or `null`. */
function blocked(today: KeepsakePictures, coin: string): string | null {
  if (today.paused) return PAUSED;
  if (!today.open) return "現在還沒有圖可以抽。";
  if (today.left === 0) return "今天抽完了，明天再來。";
  if (today.balance !== null && today.balance < today.price) {
    return `${coin}不夠，你有 ${today.balance}。`;
  }
  return null;
}

/** `image`, or `null` when it cannot be had: the card is told in words alone then. */
async function imageOf(
  image: Promise<KeepsakeCardImage | null> | undefined,
): Promise<KeepsakeCardImage | null> {
  try {
    return (await image) ?? null;
  } catch (error) {
    log.warn({ error: errorMessage(error) }, "cannot show a card for its reply");
    return null;
  }
}

/** Registers `/card`, and the buttons of a moment she offers to draw. */
export function registerCard(
  registry: CommandRegistry,
  services: ServiceLookup,
  site: string | null,
): void {
  const coin = services.get(CurrencyKey) ?? DEFAULT_CURRENCY;
  const her = (services.get(CharacterKey) ?? DEFAULT_CHARACTER).pronoun;

  /** The panel over `today`: `note` is said under the card, `key` is the next draw's. */
  const panel = async (
    keepsakes: Keepsakes,
    inv: Invocation,
    today: KeepsakePictures,
    { note = null, key = newId() }: { note?: string | null; key?: string } = {},
  ): Promise<CommandReply> => {
    const { keepsake, latest } = today;
    let words: CardBlock[] = [{ type: "text", text: "你還沒有卡片。" }];
    let image: KeepsakeCardImage | null = null;
    let alt = "";
    if (keepsake !== undefined) {
      words = keepsakeText(keepsake, coin, her);
      image = await imageOf(keepsakes.cardImage(keepsake.serial));
      alt = `第 ${keepsake.number} 張`;
    } else if (latest !== null) {
      words = pictureText(latest, her, today.paused);
      if (latest.picture !== null) {
        image = await imageOf(keepsakes.pictureImage(inv.invoker, latest.serial));
        alt = latest.picture.title;
      }
    }
    const why = blocked(today, coin);
    const left = today.left === null ? null : `今天還能抽 ${today.left} 張。`;
    const under = [note, why ?? left].filter((x) => x !== null);
    const picture = pictureParts(image === null ? null : { ...image, alt });
    return cardReply(
      [
        ...picture.blocks,
        ...words,
        ...(under.length > 0 ? [{ type: "muted" as const, text: under.join("\n") }] : []),
        {
          type: "buttons",
          buttons: [
            {
              id: componentId(ROUTES.draw, today.price, key),
              label: `抽一張 · ${today.price} ${coin}`,
              style: "primary",
              disabled: why !== null,
            },
            { id: componentId(ROUTES.odds), label: "機率", style: "secondary" },
            ...siteLinks(site, [{ path: SITE.cards, label: "收藏" }]),
          ],
        },
      ],
      {
        title: keepsake === undefined ? "你的卡片" : "你的紀念卡",
        files: picture.files,
        session: { initiatorOnly: true },
      },
    );
  };

  /** Draws the card of one press and shows it, with the button for the next one. */
  const draw = async (
    keepsakes: Keepsakes,
    inv: ComponentInvocation,
    { price, key }: DrawPress,
  ): Promise<CommandReply> => {
    const before = await keepsakes.pictures(inv.invoker);
    if (before.price !== price) return panel(keepsakes, inv, before, { note: PRICE_CHANGED });
    const who = { account: inv.invoker, name: inv.invoker_display_name, avatar_url: null };
    // On the invoker's own platform (no default platform, v5-architecture §6).
    const drawn = await keepsakes.drawPicture(who, `${inv.invoker.platform}:${key}`, inv.context);
    const after = await keepsakes.pictures(inv.invoker);
    // A refused draw keeps its key: tried again, it is still the one order.
    if (!drawn.ok) {
      const note = blocked(after, coin) === null ? drawn.message : null;
      return panel(keepsakes, inv, after, { note, key });
    }
    const paid = drawn.charged > 0 ? `花了 ${drawn.charged} ${coin}。` : null;
    return panel(keepsakes, inv, { ...after, latest: drawn.value }, { note: paid });
  };

  /** Runs `run` with the service; a failure is a neutral notice. */
  const guard = async <T>(
    run: (keepsakes: Keepsakes) => Promise<T>,
    wrap: (reply: CommandReply) => T,
  ): Promise<T> => {
    const keepsakes = services.get(KeepsakesKey);
    if (!keepsakes) return wrap(notice("info", UNAVAILABLE));
    try {
      return await run(keepsakes);
    } catch (error) {
      log.warn({ error: errorMessage(error) }, "/card failed");
      return wrap(notice("warn", UNAVAILABLE));
    }
  };

  const components: AnyComponentRoute[] = [
    defineRoute<DrawPress>({
      route: ROUTES.draw,
      requiresSession: true,
      parse: drawPress,
      handle: (inv, press) =>
        guard(
          async (keepsakes) => ComponentResult.update(await draw(keepsakes, inv, press)),
          ComponentResult.reply,
        ),
    }),
    defineRoute({
      route: ROUTES.odds,
      ephemeral: true,
      handle: () =>
        guard(async (keepsakes) => {
          const odds = await keepsakes.cardOdds();
          return ComponentResult.reply(
            odds === null
              ? notice("info", UNAVAILABLE)
              : cardReply(oddsText(odds), { title: "抽卡的機率" }),
          );
        }, ComponentResult.reply),
    }),
    ...momentRoutes(services),
  ];
  registry.registerPanel(
    commandSpec("card", `看你最新的卡片，也能用${coin}抽一張${her}的圖`, {
      permission: CARD_NODE,
      ephemeral: true,
    }),
    (inv) =>
      guard(
        async (keepsakes) => panel(keepsakes, inv, await keepsakes.pictures(inv.invoker)),
        (reply) => reply,
      ),
    { components },
  );
}
