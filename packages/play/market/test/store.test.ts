// The rows of the auction there was (removed 2026-12) stay: a merge still moves the bids, and a Space
// view is not made of them. And the migration to add when the whole plugin is removed.

import { describe, expect, it } from "vitest";
import { retireMarketSql } from "../src/migrations.js";
import { CAROL, DAY, rig, T0 } from "./rig.js";

describe("the rows of the auction there was", () => {
  it("are left alone, and move with the person in a merge", async () => {
    const r = await rig();
    const db = r.raw.db;
    db.run(`INSERT INTO market_lots (id, week, space_id, kind, status, picked_by, opens_at, ends_at,
      created_at) VALUES ('L', 1, 'gone', 'frame', 'open', 'rotation', 1, 2, 1)`);
    db.run(`INSERT INTO market_bids (id, lot_id, person_id, platform, account_id, name, amount, hold,
      status, created_at) VALUES ('B', 'L', 'p-bob', 'discord', '2', 'Bob', 50, 50, 'leading', 1)`);
    expect(r.store.unsettledSpaces()).toEqual([]);
    await r.service.tick();
    expect(db.get("SELECT status FROM market_lots WHERE id = 'L'")?.status).toBe("open");
    expect(r.store.merge("p-alice", "p-bob").counts).toMatchObject({ market_bids: 1 });
    expect(db.get("SELECT person_id FROM market_bids WHERE id = 'B'")?.person_id).toBe("p-alice");
  });
});

describe("the retire migration", () => {
  it("gives back every hold never released and every ticket of a week not drawn", async () => {
    const r = await rig();
    const db = r.raw.db;
    db.run(`CREATE TABLE economy_ledger (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL,
      person_id TEXT NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL, ref TEXT,
      idem_key TEXT, ts INTEGER NOT NULL)`);
    const HOLD1 = "01JHOLD0000000000000000001";
    const HOLD2 = "01JHOLD0000000000000000002";
    const TIX1 = "01JTIX00000000000000000001";
    const rows: [string, string, number, string, string | null, string][] = [
      // A hold still out, one released, a won lot's burn.
      [HOLD1, "p-alice", -50, "auction_hold", "lot:L", "auction_hold:B1"],
      [HOLD2, "p-bob", -70, "auction_hold", "lot:L", "auction_hold:B2"],
      ["01JREL00000000000000000002", "p-bob", 70, "auction_release", HOLD2, "release:x"],
      ["01JWON00000000000000000003", "p-bob", -70, "auction_won", "frame:L", "auction_won:L"],
      // Tickets of an open week, and of a drawn one.
      [TIX1, "p-carol", -10, "lottery_ticket", "lottery:100:1", "lottery_ticket:T1"],
      ["01JTIX00000000000000000002", "p-carol", -10, "lottery_ticket", null, "lottery_ticket:T2"],
    ];
    for (const [id, person, delta, reason, ref, key] of rows) {
      db.run(
        `INSERT INTO economy_ledger (id, person_id, delta, reason, ref, idem_key, ts)
         VALUES ($id, $person, $delta, $reason, $ref, $key, 1)`,
        { id, person, delta, reason, ref, key },
      );
    }
    r.store.ensureWeek(100, T0 + DAY);
    r.store.ensureWeek(93, T0 - DAY);
    r.store.setWeek(93, ["open"], { status: "drawn" });
    for (const [id, week] of [
      ["T1", 100],
      ["T2", 93],
    ] as const) {
      const carol = { person: "p-carol", account: CAROL, name: "Carol" };
      r.store.addTicket({ id, week, ...carol, key: id, count: 1, amount: 10 }, 20, T0);
      r.store.setTicket(id, "paid", T0);
    }
    // Twice over: what went back once is skipped.
    const [refunds = ""] = retireMarketSql.split("DROP TABLE");
    db.exec(refunds);
    db.exec(retireMarketSql);
    const back = db.all(
      "SELECT person_id, delta, ref FROM economy_ledger WHERE reason = 'refund_removed' ORDER BY person_id",
    );
    const left = "SELECT name FROM sqlite_schema WHERE name LIKE 'market_%' AND type = 'table'";
    expect(db.all(left)).toEqual([]);
    expect(back).toEqual([
      { person_id: "p-alice", delta: 50, ref: HOLD1 },
      { person_id: "p-carol", delta: 10, ref: TIX1 },
    ]);
  });
});
