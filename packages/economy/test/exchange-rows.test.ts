// The rows the deep-sea exchange wrote, and the ones its removal wrote (the `exchange` plugin's
// version 5): they read as what they were in a member's statement, and the health table counts a
// give-back of a burned buy as not recovered.

import { EXCHANGE_REASONS, newId, toTimestamp } from "@miyoria/types";
import { describe, expect, it } from "vitest";
import { ledgerOf, walletOf } from "./ledger.js";
import { ALICE, fund, rig } from "./rig.js";

const R = EXCHANGE_REASONS;

describe("the exchange's rows", () => {
  it("read as what they were, and a buy given back at cost when it closed counts as not recovered", async () => {
    const r = await rig({}, { durable: true });
    await fund(r, ALICE, 1000);
    const ledger = ledgerOf(r.store);
    const person = walletOf(r.store, ALICE);
    const row = async (delta: number, reason: string, ref: string | null, key: string) => {
      const id = newId();
      await ledger.post({
        id,
        person,
        delta,
        reason,
        ref,
        idem_key: key,
        ts: toTimestamp(r.clock.at),
      });
      return id;
    };
    const burn = await row(-500, R.burn, "o1", "exchange:order:o1:exchange_burn");
    await row(-5, R.fee, "o1", "exchange:order:o1:exchange_fee");
    await row(505, R.refund, burn, `refund:${burn}`);

    const lines = (await r.economy.statement(ALICE)).ledger.map((l) => [l.delta, l.label]);
    expect(lines).toContainEqual([-500, "交易所:買進(真實行情)"]);
    expect(lines).toContainEqual([-5, "交易所:手續費和稅(燒掉)"]);
    expect(lines).toContainEqual([505, "交易所關閉,按買進成本退回"]);
    // Burned 505, given back 505: nothing was recovered.
    expect((await r.economy.v2.health()).days.at(-1)).toMatchObject({ issued: 0, recovered: 0 });
  });
});
