// The cut a win burns, the predictions stored from when one could be bound to a game (a turtle soup,
// a game goal; the games are gone since 2026-12), and the owner's hand on any prediction.

import { type AccountRef, type JsonValue, newId, toTimestamp } from "@miyoria/types";
import { describe, expect, it } from "vitest";
import { shortId } from "../src/purse.js";
import { PURSE } from "../src/records.js";
import { v2Capabilities } from "../src/v2-tools.js";
import { ledgerOf } from "./ledger.js";
import { ALICE, BOB, balance, rig as baseRig, ERIN, fund, type Rig, rejects, say } from "./rig.js";

const MIN = 60_000;

const rig = (config: Record<string, JsonValue> = {}, options = {}) =>
  baseRig({ achievement_cap: 0, play_rewards: {}, ...config }, options);

/** Everything people and her purse hold. */
async function everything(r: Rig, accounts: AccountRef[]): Promise<number> {
  let sum = await r.economy.purse.balance();
  for (const a of accounts) sum += await balance(r, a);
  return sum;
}

/** A prediction as it was stored while the games were there: bound to one, betting open 3 minutes. */
async function stored(
  r: Rig,
  kind: "soup" | "goal",
  extra: Record<string, JsonValue> = {},
  status = "open",
): Promise<string> {
  const at = toTimestamp(r.clock.at);
  const id = newId();
  await r.economy.docs().create({
    id,
    kind: "prediction",
    owner: null,
    status,
    version: 1,
    data: {
      question: "q",
      options: ["猜中", "沒猜中"],
      closes_at: toTimestamp(r.clock.at + 3 * MIN),
      winner: null,
      source: {
        kind,
        ref: "S1",
        game: kind,
        label: kind === "soup" ? "這碗海龜湯" : "目標「蓋房子」",
      },
      settled_by: null,
      ...extra,
    },
    created_at: at,
    updated_at: at,
    space: null,
  });
  return shortId(id);
}

async function staked(r: Rig, id: string) {
  await fund(r, ALICE, 100);
  await fund(r, BOB, 100);
  await r.economy.v2.placeBet(ALICE, id, 1, 30, "a1");
  await r.economy.v2.placeBet(BOB, id, 2, 20, "b1");
}

const one = async (r: Rig, id: string) =>
  (await r.economy.v2.predictions(null)).find((p) => p.id === id);

describe("the cut a win burns", () => {
  it("takes prediction_rake of the pool from the winners and burns it; nothing when all goes back", async () => {
    const r = await rig();
    const p = await r.economy.v2.openPrediction({
      question: "q",
      options: ["a", "b"],
      minutes: 30,
    });
    await staked(r, p.id);
    const before = await everything(r, [ALICE, BOB]);
    const out = await r.economy.v2.resolvePrediction(p.id, 1);
    // 50 staked, 5%: 2 burned, Alice (the only winner) gets 48.
    expect(out).toMatchObject({ pool: 50, rake: 2, paid: 48, winners: 1, refunded: false });
    expect(await balance(r, ALICE)).toBe(100 - 30 + 48);
    // The 50 held come back to people less the 2 burned; nothing goes anywhere else.
    expect(await everything(r, [ALICE, BOB])).toBe(before + 50 - 2);
    // The burned cut is on the ledger: it passes through her purse, which keeps nothing of it.
    const purse = await ledgerOf(r.store).entries("p", PURSE, {
      reasons: ["bet_cut", "bet_rake"],
      limit: 10,
    });
    expect(purse.map((e) => [e.reason, e.delta]).sort()).toEqual([
      ["bet_cut", 2],
      ["bet_rake", -2],
    ]);

    const q = await r.economy.v2.openPrediction({
      question: "q2",
      options: ["a", "b"],
      minutes: 30,
    });
    await r.economy.v2.placeBet(ALICE, q.id, 1, 10, "a2");
    expect(await r.economy.v2.cancelPrediction(q.id)).toMatchObject({ rake: 0, refunded: true });
  });

  it("shows what a coin would return with the cut taken", async () => {
    const r = await rig({ prediction_rake: 0.1 });
    const p = await r.economy.v2.openPrediction({
      question: "q",
      options: ["a", "b"],
      minutes: 30,
    });
    await staked(r, p.id);
    // 50 in, 45 to share: 45 / 30 on the first option.
    expect((await one(r, p.id))?.options[0]?.multiplier).toBe(1.5);
  });
});

describe("a stored prediction bound to a game (the games are gone)", () => {
  it("reads as before, is not hers to call, and still takes the owner's hand", async () => {
    const r = await rig();
    for (const [kind, label] of [
      ["soup", "照這碗海龜湯的結果自動結算"],
      ["goal", "照目標「蓋房子」的結果自動結算"],
    ] as const) {
      const id = await stored(r, kind);
      expect((await one(r, id))?.settles).toEqual({ kind, label });
      await rejects(r.economy.v2.resolvePrediction(id, 1), 409);
      const called = await say(
        r,
        v2Capabilities(r.economy),
        "resolve_prediction",
        ALICE,
        `m-${kind}`,
        { prediction: id, option: "1" },
        true,
      );
      expect(called.text).toContain("不用你公布");
      expect((await one(r, id))?.status).toBe("open");
      const out = await r.economy.v2.resolvePredictionByAdmin(id, "沒猜中", "owner:1");
      expect(out).toMatchObject({ winner: "沒猜中" });
    }
  });

  it("gives every stake back prediction_auto_wait_minutes after betting closed", async () => {
    const r = await rig({ prediction_auto_wait_minutes: 30 });
    const id = await stored(r, "soup");
    await staked(r, id);
    r.clock.at += 3 * MIN + 29 * MIN;
    await r.economy.v2.sweep();
    expect((await one(r, id))?.status).toBe("closed");
    r.clock.at += 2 * MIN;
    await r.economy.v2.sweep();
    const after = await one(r, id);
    expect(after).toMatchObject({ status: "cancelled", winner: null });
    expect(after?.settled_by).toMatchObject({ by: "expired" });
    expect(await balance(r, ALICE)).toBe(100);
    expect(await balance(r, BOB)).toBe(100);
  });

  it("shows who settled one that settled by itself", async () => {
    const r = await rig();
    const by = { by: "auto", note: "海龜湯被猜中了", at: toTimestamp(r.clock.at), who: null };
    const id = await stored(r, "soup", { winner: 0, settled_by: by }, "resolved");
    expect(await one(r, id)).toMatchObject({
      status: "resolved",
      winner: "猜中",
      settled_by: by,
    });
  });
});

describe("a prediction of hers", () => {
  it("is hers to call, and has a day before it is called off", async () => {
    const r = await rig({ prediction_auto_wait_minutes: 30 });
    const p = await r.economy.v2.openPrediction({ question: "q", options: ["a", "b"], minutes: 3 });
    expect(p.settles).toEqual({ kind: "her", label: "她公布結果" });
    r.clock.at += 3 * MIN + 31 * MIN;
    await r.economy.v2.sweep();
    expect((await one(r, p.id))?.status).toBe("closed");
  });

  it("the owner settles or calls off any of them, and the record says who", async () => {
    const r = await rig();
    const p = await r.economy.v2.openPrediction({ question: "q", options: ["a", "b"], minutes: 3 });
    await staked(r, p.id);
    const out = await r.economy.v2.resolvePredictionByAdmin(p.id, "b", "owner:1");
    expect(out).toMatchObject({ winner: "b", winners: 1 });
    expect((await one(r, p.id))?.settled_by).toMatchObject({ by: "admin", who: "owner:1" });
    expect(await balance(r, BOB)).toBe(100 - 20 + 48);

    const q = await r.economy.v2.openPrediction({
      question: "q2",
      options: ["a", "b"],
      minutes: 30,
    });
    await fund(r, ERIN, 10);
    await r.economy.v2.placeBet(ERIN, q.id, 1, 10, "e1");
    expect(await r.economy.v2.cancelPredictionByAdmin(q.id, "owner:1")).toMatchObject({
      refunded: true,
    });
    expect((await one(r, q.id))?.settled_by).toMatchObject({
      by: "admin",
      note: "管理員取消了,全部退回",
    });
    expect(await balance(r, ERIN)).toBe(10);
    await rejects(r.economy.v2.resolvePredictionByAdmin(q.id, 1, "owner:1"), 409);
  });
});
