// The market's card on the panel: the lottery's pot, buyers and tickets, and the draw as what comes
// next.

import { describe, expect, it } from "vitest";
import { marketCard } from "../src/card.js";
import { MarketModule } from "../src/module.js";
import { ALICE, DRAW, type Rig, rig } from "./rig.js";

async function card(r: Rig) {
  return marketCard(await r.service.lotteryView(null), r.clock.at);
}

describe("market card", () => {
  it("tells the lottery so far, and the draw as the next thing", async () => {
    const r = await rig({ lottery_price: 10 });
    r.wallet.fund(ALICE, 100);
    expect(await r.service.buyTickets(ALICE, 3, "k1")).toMatchObject({ ok: true });
    const c = await card(r);
    expect(c.facts).toEqual([
      { label: "樂透獎池", value: 30, unit: "魚幣" },
      { label: "樂透人數", value: 1, unit: "人" },
      { label: "樂透賣出", value: 3, unit: "張" },
    ]);
    expect(c.next).toEqual({ label: "開獎", at: new Date(DRAW).toISOString() });
  });

  it("has nothing for a market with the lottery off, and nothing before the module runs", async () => {
    const r = await rig({ lottery: false });
    expect(await card(r)).toEqual({ facts: [] });
    expect(await new MarketModule().card()).toEqual({ facts: [] });
  });
});
