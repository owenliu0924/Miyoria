// The cards and fortune slips she gives people (docs/archive/design/v4-plan.md §9.3), as a port.
//
// The logic (what she writes, the day limit, the price, the refund when she cannot write) lives in
// the api module because the member page was first; this lets a command in Discord do the same
// thing without knowing any of it. A refusal is a `KeepsakeResult` with a sentence meant to be
// shown as it is, never an exception, so the same words reach the web page and the command. The
// views are the parts of `IssuedCard` / `IssuedFortune` a chat reply can use.

import type { AccountRef, ContextKey } from "./platform.js";
import { serviceKey } from "./service-key.js";

/** Who is asking: the account and the name and picture it has now. */
export interface KeepsakeWho {
  account: AccountRef;
  name: string;
  avatar_url: string | null;
}

export type KeepsakeResult<T> =
  | {
      ok: true;
      value: T;
      /** Coins this call took (0 when the thing already existed). */
      charged: number;
      /** What is left, when it is known. */
      balance: number | null;
    }
  | {
      ok: false;
      /** HTTP-like: 403 not someone she knows, 409 retry with a new key, 429 too often, 503 not now. */
      status: number;
      /** A sentence for the person. */
      message: string;
    };

/** A field she added to a slip or a card. */
export interface KeepsakeField {
  label: string;
  text: string;
}

export interface KeepsakeFortune {
  id: string;
  /** The local day it is for, `YYYY-MM-DD`. */
  date: string;
  rank: string;
  title: string;
  poem: string[];
  fields: KeepsakeField[];
  line: string | null;
}

export interface KeepsakeCard {
  /** `MYR-XXXX-XXXX-XXXX`. */
  serial: string;
  /** The nth card this person was given. */
  number: number;
  issued_at: string;
  relationship: string | null;
  line: string | null;
  stamp: string | null;
  fields: KeepsakeField[];
  foil: boolean;
  /** Its rarity; `null` on an older member card. */
  rarity: string | null;
  /** The names of the parts drawn onto it; empty on an older card. */
  parts: string[];
  /** Her expression on it, in words; `null` on an older card. */
  expression: string | null;
  /** `daily`, `milestone`, `keepsake` or `drop`; absent on an older member card. */
  kind?: string;
}

/** A picture card of someone, as a chat reply shows it. */
export interface KeepsakePicture {
  /** The copy's `MYR-XXXX-XXXX-XXXX`. */
  serial: string;
  stars: 3 | 4 | 5;
  /** The picture; `null` while she is still drawing it (five stars). */
  picture: {
    title: string;
    /** Its number among the pictures of its stars. */
    number: number;
    /** The day it happened (`YYYY-MM-DD`), on a picture of one. */
    happened_at: string | null;
  } | null;
}

/** The picture cards of someone, today. */
export interface KeepsakePictures {
  /** Whether there is anything to draw now. */
  open: boolean;
  price: number;
  per_day: number;
  /** Draws left today. */
  left: number;
  /** Their newest copy. */
  latest: KeepsakePicture | null;
  /**
   * The keepsake card she gave them just now, the first time they looked (they were here before
   * the cards); absent otherwise. Shown before anything is drawn.
   */
  keepsake?: KeepsakeCard;
}

/** A person's relationship cards: their dex by series, titles, the old collectibles. */
export interface KeepsakeCardBook {
  series: { name: string; owned: number; total: number; title: string; complete: boolean }[];
  /** Parts collected, of every part a card can have. */
  parts: { owned: number; total: number };
  titles: string[];
  /** The closed series 舊收藏: the old collectibles, by name with how many. */
  legacy: { name: string; count: number }[];
}

/** The public odds of a draw, as a chat reply prints them. */
export interface KeepsakeOdds {
  price: number;
  per_day: number;
  /** `shown` is a percentage with two decimals, without the sign (`"12.50"`). */
  stars: { stars: number; shown: string }[];
  /** Within this many draws one has four stars or more; `null`: there are no four-star pictures. */
  guarantee4: number | null;
  /** Within this many draws one has five stars. */
  guarantee5: number;
}

export interface Keepsakes {
  /** Today's slip, if one was drawn, and what drawing one costs (0 without a wallet). */
  fortuneToday(account: AccountRef): Promise<{ fortune: KeepsakeFortune | null; price: number }>;
  /**
   * Draws today's slip: pays, she writes it, it is kept. Asking again the same day answers the
   * same slip and charges nothing. `key` names this one attempt (an interaction id).
   */
  drawFortune(who: KeepsakeWho, key: string): Promise<KeepsakeResult<KeepsakeFortune>>;
  /** Their picture cards: what a draw costs, how many are left, and the newest. */
  pictures(account: AccountRef): Promise<KeepsakePictures>;
  /**
   * Draws a picture card, paid. `place` is where it was asked for: a five-star one is told of there
   * once it is drawn.
   */
  drawPicture(
    who: KeepsakeWho,
    key: string,
    place: ContextKey | null,
  ): Promise<KeepsakeResult<KeepsakePicture>>;
  /** The picture of their copy `serial`; `null` when it is not theirs or not there. Never throws. */
  pictureImage(account: AccountRef, serial: string): Promise<KeepsakeCardImage | null>;
  /** Their dex, titles and old collectibles. */
  cardBook(account: AccountRef): Promise<KeepsakeResult<KeepsakeCardBook>>;
  /** The public odds of a draw; `null` without the cards. */
  cardOdds(): Promise<KeepsakeOdds | null>;
  /**
   * The picture of the card `serial`, the whole card as a PNG: the same one its link preview shows
   * (her rendered picture when there is one, the fixed portrait otherwise). `null` for a card it
   * cannot draw (unknown, voided, no renderer); never throws.
   */
  cardImage?(serial: string): Promise<KeepsakeCardImage | null>;
}

/** A card as an image. */
export interface KeepsakeCardImage {
  /** A file name for the attachment. */
  name: string;
  data: Uint8Array;
  contentType: string;
}

export const KeepsakesKey = serviceKey<Keepsakes>("Keepsakes");
