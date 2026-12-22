// The relationship cards as the rest of Core uses them (`CardsKey`): the cards nobody pays for, a
// person's dex and titles, and every older card they still have (docs/archive/design/v5-play.md §2,
// §6). The cards people draw for coins are pictures of her (`pictures.ts`).
//
// Two kinds are given: a milestone card when a bond enters a tier it had never reached (§6.1), and
// the keepsake of someone who came over from the old records (§10.2 P5). Each is issued once per
// person and occasion (the store's `issue_key`), one person's one at a time.

import { getLogger } from "@miyoria/runtime/kernel";
import type { LegacySnapshot } from "@miyoria/store";
import { BOND_LADDER, type BondTier, type Clock, type PersonId } from "@miyoria/types";
import type { Part, Rarity, Slot } from "./catalogue.js";
import { type CardsConfig, drawRules } from "./config.js";
import { type SeriesProgress, seriesProgress } from "./dex.js";
import type { Random } from "./draw.js";
import type { CardFaces, OccasionFace } from "./faces.js";
import { LEGACY_SERIES, type LegacyItem } from "./legacy.js";
import { newSerial } from "./serial.js";
import {
  type CardKind,
  type CardRecord,
  type CardStore,
  type CardTitle,
  type DexEntry,
  type IssuedCard,
  issueKey,
} from "./store.js";
import { Turns } from "./turns.js";

const log = getLogger("cards");

const DAY_MS = 86_400_000;

/**
 * What a card nobody pays for came to: issued (or the one of the same key already there,
 * `issued.again`), or not, because no card should name them now (`no_face`) or the occasion is not
 * one (`not_eligible`).
 */
export type FreeResult =
  | { ok: true; issued: IssuedCard }
  | { ok: false; reason: "no_face" | "not_eligible" };

/** One part a person has, with what it is. */
export interface DexPart extends DexEntry {
  name: string;
  slot: Slot;
  rarity: Rarity;
  series: string | null;
}

/** A person's dex page: theirs alone unless they say otherwise; nobody is ranked. */
export interface DexView {
  parts: DexPart[];
  series: SeriesProgress[];
  titles: CardTitle[];
  /** The old collectibles they had, as the closed series 舊收藏 (read only). */
  legacy: { series: typeof LEGACY_SERIES; items: LegacyItem[] };
}

export interface CardServiceOptions {
  config: CardsConfig;
  clock: Clock;
  /** Default `Math.random`. */
  random?: Random;
  /** Default `newSerial` (`MYR-XXXX-XXXX-XXXX` from the system's CSPRNG). */
  newSerial?: () => string;
  /** Told of every card issued (what she hears of it, `notes.ts`); its errors are logged. */
  onIssued?: (issued: IssuedCard) => void;
  /**
   * Whether `person` came over from the old records (and so has a keepsake card); default
   * nobody.
   */
  migrated?: (person: PersonId) => boolean;
}

/** The start (epoch ms) of the local day of `now` at `offsetMinutes` from UTC. */
export function dayStart(now: number, offsetMinutes: number): number {
  const offset = offsetMinutes * 60_000;
  return Math.floor((now + offset) / DAY_MS) * DAY_MS - offset;
}

export class CardService {
  readonly #store: CardStore;
  readonly #o: CardServiceOptions;
  readonly #random: Random;
  readonly #serial: () => string;
  readonly #turns = new Turns();

  constructor(store: CardStore, options: CardServiceOptions) {
    this.#store = store;
    this.#o = options;
    this.#random = options.random ?? Math.random;
    this.#serial = options.newSerial ?? newSerial;
  }

  get config(): CardsConfig {
    return this.#o.config;
  }

  /**
   * The milestone card of `tier` for `person` (docs/archive/design/v5-play.md §6.1, P4): the bond entered
   * a tier it had never reached. One per tier per person, whatever happens after (down and up again
   * gives nothing new), so at most one per tier above 認識: 15. A tier given a card before whose
   * card is gone (they asked her to forget them, and the heart's tier floor went with it) gives
   * none: `not_eligible`. `face` is asked for only when there is no such card yet.
   */
  issueMilestone(
    person: PersonId,
    tier: BondTier,
    face: () => Promise<OccasionFace | null>,
  ): Promise<FreeResult> {
    const known = BOND_LADDER.some((t) => t.min === tier.min && t.label === tier.label);
    if (!known || tier.min <= 0) {
      return Promise.resolve({ ok: false, reason: "not_eligible" });
    }
    return this.#issueFree(person, "milestone", issueKey.milestone(tier.min), face, () =>
      this.#store.milestoneGiven(person, tier.min),
    );
  }

  /**
   * The keepsake card of someone who came over from the old records (P5): one each, whatever tier
   * they were at (no milestone is given backwards), issued the first time they open their cards.
   * Free like a milestone card. `not_eligible` for anyone else, and for someone given one before
   * whose card is gone (they asked her to forget them); nobody is sent anything for it.
   */
  keepsake(person: PersonId, face: () => Promise<OccasionFace | null>): Promise<FreeResult> {
    if (this.#o.migrated?.(person) !== true) {
      return Promise.resolve({ ok: false, reason: "not_eligible" });
    }
    return this.#issueFree(person, "keepsake", issueKey.keepsake, face, () =>
      this.#store.keepsakeGiven(person),
    );
  }

  /** What the import from the V4 database kept of `person` (D4); `null`: it did not bring them. */
  importedLegacy(person: PersonId): LegacySnapshot | null {
    return this.#store.importedLegacy(person);
  }

  /**
   * Her line for up to `limit` keepsake cards that have none (issued with facts only, so opening
   * one's cards never waits on a model), oldest first, each in its person's turn: asked for through
   * `faces` (the api's writer, with its moderation and its no-other-names filter), told what the
   * card already says, and put on the card if it still has no line. A card she wrote nothing for
   * that passed is tried again on a later pass, at most `KEEPSAKE_LINE_TRIES` times. `rewritten` is
   * told of each card that got its line (its kept pictures go). Safe to run again at any time, and
   * after a restart: what is done is on the cards.
   */
  async writeKeepsakeLines(
    faces: CardFaces,
    limit: number,
  ): Promise<{ written: number; tried: number }> {
    const result = { written: 0, tried: 0 };
    for (const candidate of this.#store.keepsakesWithoutLine(limit)) {
      const done = await this.#turns.run(candidate.person, async () => {
        const card = this.#store.card(candidate.serial);
        if (card === null || card.face.line !== null) return null;
        const face = await faces.face(card.person, { kind: "keepsake", facts: card.face.fields });
        const line = face?.face.line ?? null;
        return this.#store.setKeepsakeLine(card.serial, line);
      });
      if (done === null) continue;
      result.tried += 1;
      if (!done) continue;
      result.written += 1;
      try {
        faces.rewritten?.(candidate.serial);
      } catch (error) {
        log.warn(
          { serial: candidate.serial, err: String(error) },
          "cards: cannot drop a rewritten card's pictures",
        );
      }
    }
    return result;
  }

  /**
   * A free card of `kind` for `key`, once per person; the one already there when it exists.
   * `given`: whether one was given before and is gone, so none is given now.
   */
  #issueFree(
    person: PersonId,
    kind: CardKind,
    key: string,
    face: () => Promise<OccasionFace | null>,
    given?: () => boolean,
  ): Promise<FreeResult> {
    return this.#turns.run(person, async (): Promise<FreeResult> => {
      const { config, clock } = this.#o;
      const found = this.#store.byKey(person, key);
      if (found !== null) {
        return { ok: true, issued: { card: found, new_parts: [], titles: [], again: true } };
      }
      if (given?.() === true) return { ok: false, reason: "not_eligible" };
      const words = await face();
      if (words === null) return { ok: false, reason: "no_face" };
      const issued = this.#store.issue({
        person,
        kind,
        serial: this.#serial(),
        face: words.face,
        relationship: words.relationship,
        rules: drawRules(config),
        random: this.#random,
        now: clock.now(),
        key,
      });
      if (!issued.again) this.#told(issued);
      return { ok: true, issued };
    });
  }

  /** Tells `onIssued` of a card; its errors are logged. */
  #told(issued: IssuedCard): void {
    try {
      this.#o.onIssued?.(issued);
    } catch (error) {
      log.warn(
        { person: issued.card.person, serial: issued.card.serial, err: String(error) },
        "cards: cannot tell her about a card",
      );
    }
  }

  catalogue(): Part[] {
    return this.#store.catalogue();
  }

  card(serial: string): CardRecord | null {
    return this.#store.card(serial);
  }

  cards(person: PersonId, options: { limit?: number; before?: string } = {}): CardRecord[] {
    return this.#store.cards(person, options);
  }

  dex(person: PersonId): DexView {
    const catalogue = this.#store.catalogue();
    const byId = new Map(catalogue.map((p) => [p.id, p]));
    const entries = this.#store.dex(person);
    const parts: DexPart[] = entries.flatMap((e) => {
      const p = byId.get(e.part);
      return p === undefined
        ? []
        : [{ ...e, name: p.name, slot: p.slot, rarity: p.rarity, series: p.series }];
    });
    return {
      parts,
      series: seriesProgress(catalogue, new Set(entries.map((e) => e.part))),
      titles: this.#store.titles(person),
      legacy: { series: LEGACY_SERIES, items: this.#store.legacy(person) },
    };
  }

  /**
   * Makes one of their titles shown to others or theirs alone (private when earned); the title as
   * it is now, `null` when they have none of `series`.
   */
  setTitlePublic(person: PersonId, series: string, value: boolean): CardTitle | null {
    return this.#store.setTitlePublic(person, series, value);
  }

  /** The titles `person` chose to show others, earliest first: all anyone else may see of them. */
  publicTitles(person: PersonId): CardTitle[] {
    return this.#store.titles(person).filter((t) => t.public);
  }

  /** How many cards `person` has. */
  count(person: PersonId): number {
    return this.#store.countOf(person);
  }

  /**
   * Deletes the cards of `person` (when they ask her to forget them, like the member cards were):
   * no card of theirs checks out any more, and their pictures go too. Their dex and titles go with
   * the plugin's own hook.
   */
  deleteCards(person: PersonId): number {
    return this.#store.deleteCards(person);
  }
}
