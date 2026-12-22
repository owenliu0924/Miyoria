// What is on the stage, over whichever page is open: a draw, one she is drawing, or one she has
// finished. `PictureNews` shows it; anything else only asks for it.

import { useSyncExternalStore } from "react";
import type { CardPicture, DrawnPictures } from "@miyoria/contracts/api";

/** A draw of ten that was shown already, to come back to. */
export type ShownTen = { key: string; drawn: DrawnPictures };

export type OnStage =
  /** `drawn`: null until the Core has answered. `shown`: only all of them together. */
  | { kind: "draw"; key: string; count: 1 | 10; drawn: DrawnPictures | null; shown?: true }
  | { kind: "wait"; key: string }
  /** `ten`: the draw it came in, when they are still at that. */
  | { kind: "ready"; key: string; ten?: ShownTen | undefined };

let now: OnStage | null = null;
const listeners = new Set<() => void>();

export const stage = {
  put(next: OnStage | null) {
    now = next;
    for (const tell of listeners) tell();
  },
  /** She is drawing the picture of `serial`. */
  wait: (serial: string) => stage.put({ kind: "wait", key: serial }),
  /** The picture of `serial` is finished and they have not seen it. */
  reveal: (serial: string, ten?: ShownTen) => stage.put({ kind: "ready", key: serial, ten }),
  /** Back to all ten, the five-star picture of `serial` with them. */
  back: ({ key, drawn }: ShownTen, serial: string, picture: CardPicture) =>
    stage.put({ kind: "draw", key, count: 10, shown: true, drawn: { ...drawn, cards: drawn.cards.map((c) => (c.serial === serial ? { ...c, picture } : c)) } }),
  close: () => stage.put(null),
  now: () => now,
};

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => {
    listeners.delete(tell);
  };
};
export const useStage = (): OnStage | null => useSyncExternalStore(subscribe, stage.now);
