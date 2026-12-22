// `/card`: the invoker's latest card and the way to the rest of them on the site. It only looks:
// drawing a card, the dex and the wishlist are on the site.

import { errorMessage, getLogger, type ServiceLookup } from "@miyoria/runtime/kernel";
import { type KeepsakeCard, type KeepsakeCardImage, KeepsakesKey } from "@miyoria/types";
import { CARD_NODE } from "./keepsakes.js";
import type { CommandRegistry } from "./registry.js";
import { type CardBlock, type CommandReply, cardReply, notice, pictureParts } from "./reply.js";
import { SITE, siteLinks } from "./site.js";
import { commandSpec, type Invocation } from "./spec.js";

const log = getLogger("commands.card");

const UNAVAILABLE = "卡片現在看不到。";

function describe(card: KeepsakeCard): CardBlock[] {
  const head = [`第 ${card.number} 張`, card.rarity, card.foil ? "閃卡" : null]
    .filter((x) => x !== null)
    .join("　");
  return [
    { type: "text", text: card.line ? `${head}\n${card.line}` : head },
    { type: "muted", text: `編號 ${card.serial}` },
  ];
}

async function latestCard(
  services: ServiceLookup,
  site: string | null,
  inv: Invocation,
): Promise<CommandReply> {
  const keepsakes = services.get(KeepsakesKey);
  if (!keepsakes) return notice("info", UNAVAILABLE);
  const links = siteLinks(site, [{ path: SITE.cards, label: "我的卡片" }]);
  const more: CardBlock[] = links.length > 0 ? [{ type: "buttons", buttons: links }] : [];
  try {
    const cards = await keepsakes.cardsToday(inv.invoker);
    const card = cards.keepsake ?? cards.latest;
    if (card === null) {
      return cardReply([{ type: "text", text: "你還沒有卡片。" }, ...more], { title: "你的卡片" });
    }
    let image: KeepsakeCardImage | null = null;
    try {
      image = (await keepsakes.cardImage?.(card.serial)) ?? null;
    } catch (error) {
      log.warn({ error: errorMessage(error) }, "cannot draw a card");
    }
    const picture = pictureParts(image === null ? null : { ...image, alt: `第 ${card.number} 張` });
    return cardReply([...picture.blocks, ...describe(card), ...more], {
      title: "你最新的卡片",
      files: picture.files,
    });
  } catch (error) {
    log.warn({ error: errorMessage(error) }, "cannot show the latest card");
    return notice("warn", UNAVAILABLE);
  }
}

/** Registers `/card`. */
export function registerCard(
  registry: CommandRegistry,
  services: ServiceLookup,
  site: string | null,
): void {
  registry.registerPanel(
    commandSpec("card", "看你最新的卡片", { permission: CARD_NODE, ephemeral: true }),
    (inv) => latestCard(services, site, inv),
  );
}
