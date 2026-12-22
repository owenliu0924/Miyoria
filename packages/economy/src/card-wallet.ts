// The wallet her cards are paid through (`CardWalletKey`, docs/archive/design/v5-play.md §2): a card
// is one row of the ledger under the reason it was charged for, keyed by the card's serial so a
// retry is the same charge. A card that could not be written is given back once, found by its
// serial, as one `card_refund` row keyed on its charge; the daily card and its foil, not sold any
// more, are looked for too, for a charge a stop left open. A charge that was given back is never
// answered as paid again. A stranger or someone she blocked cannot pay; a refund still reaches
// someone blocked since, as with every refund, what was taken is theirs.

import { CARD_REASONS, type CardCharge, type CardPayer, type CardWallet } from "@miyoria/types";
import { type EconomyService, type Member, STRANGER } from "./economy.js";
import { EconomyError } from "./types.js";

/** What a card may have been charged as. */
const CHARGED = [CARD_REASONS.picture, CARD_REASONS.moment, CARD_REASONS.daily, "card_foil"];
/** A charge of this key was given back: a retry is a new try, not this one. */
const GIVEN_BACK = "這筆已經退回了,請再試一次";

export class EconomyCardWallet implements CardWallet {
  constructor(private readonly e: EconomyService) {}

  async #member(payer: CardPayer): Promise<Member | null> {
    try {
      return await this.e.member(payer.account);
    } catch {
      return null;
    }
  }

  /** Whether the charge `receipt` of `who` was given back. */
  async #givenBack(who: Member, receipt: string): Promise<boolean> {
    return (await this.e.ledger().byKey(this.e.profile, who.wallet, `refund:${receipt}`)) !== null;
  }

  async balance(payer: CardPayer): Promise<number | null> {
    const who = await this.#member(payer);
    return who === null ? null : this.e.ledger().balance(this.e.profile, who.wallet);
  }

  async spend(payer: CardPayer, amount: number, reason: string, key: string): Promise<CardCharge> {
    const who = await this.#member(payer);
    if (who === null) return { ok: false, reason: "refused", message: STRANGER };
    try {
      const spent = await this.e.serial(() =>
        this.e.spend(who, amount, reason, key, `${reason}:${key}`),
      );
      if (!spent.fresh && (await this.#givenBack(who, spent.entry.id))) {
        return { ok: false, reason: "refused", message: GIVEN_BACK };
      }
      return { ok: true, receipt: spent.entry.id, balance: spent.balance };
    } catch (error) {
      return this.#refusal(who, error);
    }
  }

  async #refusal(who: Member, error: unknown): Promise<CardCharge> {
    if (!(error instanceof EconomyError)) throw error;
    if (error.status === 402) {
      const balance = await this.e.ledger().balance(this.e.profile, who.wallet);
      return { ok: false, reason: "insufficient", balance };
    }
    if (error.status === 429) return { ok: false, reason: "capped", message: error.message };
    return { ok: false, reason: "refused", message: error.message };
  }

  async refund(payer: CardPayer, key: string, reason: string): Promise<number> {
    const who = await this.e.holder(payer.account);
    return this.e.serial(async () => {
      const ledger = this.e.ledger();
      let back = 0;
      for (const charged of CHARGED) {
        const charge = await ledger.byKey(this.e.profile, who.wallet, `${charged}:${key}`);
        if (charge === null || charge.delta >= 0 || (await this.#givenBack(who, charge.id))) {
          continue;
        }
        const post = await ledger.post(
          this.e.entryFor(who, -charge.delta, reason, charge.id, `refund:${charge.id}`),
        );
        if (post.status === "posted") back += -charge.delta;
        else if (post.status !== "duplicate") {
          this.e.log.warn(
            { person: payer.person, receipt: charge.id, status: post.status },
            "cards: the refund of a card was not posted",
          );
        }
      }
      return back;
    });
  }
}
