// Links to the site (the member pages and her room). The address comes from the configuration
// through the `commands` module; without one there is no link, and a reply keeps its words.

import type { ServiceLookup } from "@miyoria/runtime/kernel";
import { serviceKey } from "@miyoria/types";
import type { CardButton, CommandReply } from "./reply.js";

/** The site's origin (`https://example.com`), provided by the `commands` module when it is known. */
export const SiteKey = serviceKey<string>("Site");

/** Paths of the site that replies link to. */
export const SITE = {
  home: "/",
  me: "/me",
  gifts: "/me/gifts",
  wallet: "/me/wallet",
  cards: "/me/cards",
  play: "/me/play",
  room: "/her",
} as const;

/** A link button to `path` of the site at `origin`; none without an address. */
export function siteLinks(
  origin: string | null | undefined,
  links: readonly { path: string; label: string }[],
): CardButton[] {
  if (!origin) return [];
  const base = origin.replace(/\/+$/u, "");
  return links.map(({ path, label }) => ({
    id: "site",
    label,
    style: "secondary",
    url: `${base}${path}`,
  }));
}

/** `reply` with a link button to `path` of the site under it; unchanged without an address. */
export function withSiteLink(
  reply: CommandReply,
  services: ServiceLookup,
  path: string,
  label: string,
): CommandReply {
  const buttons = siteLinks(services.get(SiteKey), [{ path, label }]);
  if (!reply.card || buttons.length === 0) return reply;
  return {
    ...reply,
    card: { ...reply.card, blocks: [...reply.card.blocks, { type: "buttons", buttons }] },
  };
}
