// The order of a show, and where "skip" goes in it.

import type { CardPicture, DrawnPictures } from "@miyoria/contracts/api";
import type { Stars } from "./timeline";

export type DrawnCard = DrawnPictures["cards"][number];

export type Step =
  | { at: "fall" }
  | { at: "card"; card: DrawnCard; picture: CardPicture }
  /** She takes the gold star out of the snow, and draws. */
  | { at: "pick" }
  | { at: "wait"; serial: string }
  /** The finished picture: she holds the star, draws it by hand, and there it is. */
  | { at: "hold"; serial: string }
  | { at: "drawn"; serial: string }
  | { at: "own"; serial: string }
  | { at: "result" };

/** Better cards come later; among as many stars they stay in the order they came. */
export const inOrder = (cards: readonly DrawnCard[]): DrawnCard[] => [...cards].sort((a, b) => a.stars - b.stars);

/** `calm`: without the scenes in between. */
export function stepsOf({ cards }: DrawnPictures): Step[] {
  const shown = inOrder(cards).flatMap<Step>((card) => (card.picture && card.stars !== 5 ? [{ at: "card", card, picture: card.picture }] : []));
  const five = cards.find((c) => c.stars === 5);
  const last: Step[] = cards.length > 1 ? [{ at: "result" }] : [];
  return [{ at: "fall" }, ...shown, ...(five ? [{ at: "pick" } as const, { at: "wait", serial: five.serial } as const] : []), ...last];
}

export const readySteps = (serial: string): Step[] => [
  { at: "hold", serial },
  { at: "drawn", serial },
  { at: "own", serial },
];

/** Where "skip" goes from step `i`: the five-star card ahead if there is one, else the end. */
export function skipFrom(steps: readonly Step[], i: number): number {
  const five = steps.findIndex((s, n) => n > i && s.at === "pick");
  return five === -1 ? steps.length - 1 : five;
}

/** What fell, the best last. */
export const fellOf = ({ cards }: DrawnPictures): Stars[] => inOrder(cards).map((c) => c.stars as Stars);
