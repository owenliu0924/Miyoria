// What predictions that settle by themselves are bound to and settled on (docs/archive/design/v5-play.md
// §4.2: "由遊戲和直播的事件自動結算"). Only what the system itself saw, never anything a member
// typed:
//
// * `soup`: a turtle soup going on (`PartyOverview` lists it). The party module tells when it
//   ends (`PartyOutcomes`): guessed (the referee's ruling as the game took it) settles 「猜中」,
//   ended any other way 「沒猜中」. A soup that ends with the module shutting down is never told:
//   nothing is known, and the sweep gives every stake back when the wait runs out.
//
// A prediction bound to `goal` (a game goal of hers, before the games were removed) is no longer
// settled by anything: the sweep gives every stake back once its wait runs out.

import { errorMessage } from "@miyoria/runtime/kernel";
import {
  type ContextKey,
  contextKeyEquals,
  type PartyOutcome,
  type PartyOutcomes,
  PartyOverviewKey,
  PlacesKey,
} from "@miyoria/types";
import type { EconomyService } from "./economy.js";
import type { PredictionDesk, PredictionSource } from "./predictions.js";
import { spaceAt } from "./spaces.js";
import type { PredictionBindKind, PredictionSourceKind } from "./v2-types.js";

export class PredictionWatch implements PartyOutcomes {
  constructor(
    private readonly e: EconomyService,
    private readonly desk: PredictionDesk,
  ) {}

  /** What a prediction opened now would be bound to; `null` when there is nothing (or too much). */
  bind(kind: PredictionBindKind, context: ContextKey | null): PredictionSource | null {
    // A soup of another server is never this one's to bet on.
    const places = this.e.services.get(PlacesKey);
    const space = spaceAt(places, context);
    const soups = (this.e.services.get(PartyOverviewKey)?.snapshot().sessions ?? []).filter(
      (s) => s.game === "soup" && (space === null || spaceAt(places, s.context) === space),
    );
    const here = context === null ? [] : soups.filter((s) => contextKeyEquals(s.context, context));
    const soup = here.length === 1 ? here[0] : soups.length === 1 ? soups[0] : undefined;
    if (soup === undefined) return null;
    return { kind, ref: soup.id, game: "soup", label: "這碗海龜湯" };
  }

  /** A party game ended (`PartyOutcomesKey`): a soup settles what is bound to it. */
  async ended(o: PartyOutcome): Promise<void> {
    if (o.game !== "soup") return;
    const result = o.solved === null ? null : o.solved ? 0 : 1;
    const note =
      o.solved === null
        ? "看不出海龜湯的結果,全部退回"
        : o.solved
          ? "海龜湯被猜中了"
          : "海龜湯沒有人猜中就結束了";
    await this.#settle("soup", { ref: o.session, game: "soup" }, result, note);
  }

  async #settle(
    kind: PredictionSourceKind,
    match: { ref?: string; game: string },
    result: number | null,
    note: string,
  ): Promise<void> {
    try {
      await this.desk.settleFrom(kind, match, result, note);
    } catch (error) {
      this.e.log.warn({ err: errorMessage(error), kind }, "cannot settle predictions on it");
    }
  }
}
