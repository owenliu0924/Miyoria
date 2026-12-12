// The exchange's tables after the feature was removed: an existing database's rows are still moved
// by a merge, and kept when their person asks to be forgotten (money records, like the ledger).

import { openTestDb, type TestDb } from "@miyoria/store/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { exchangeSchema } from "../src/migrations.js";
import { type ExchangeStore, exchangeTables } from "../src/store.js";
import { economyLedgerSchema } from "./economy-ledger.js";

let raw: TestDb;
let store: ExchangeStore;

const count = (table: string, where = "1"): number =>
  Number(raw.db.get(`SELECT count(*) AS n FROM ${table} WHERE ${where}`)?.n);

/** What `person` left: an account, a real order, its position and fill, a watch mark. */
function traded(person: string, n: number): void {
  raw.db.run(
    `INSERT INTO exchange_accounts (person_id, opened_at, leverage_at, hide_boards, show_holdings, updated_at)
     VALUES ($person, $at, NULL, $hide, 0, $at)`,
    { person, at: 1000 + n, hide: n % 2 },
  );
  raw.db.run(
    `INSERT INTO exchange_real_orders (id, person_id, platform, account_id, name, request_key, code,
       side, coins, margin, exposure, fee, leverage, qty, placed_at, expires_at, status)
     VALUES ($id, $person, 'discord', 'a', 'n', 'k', '2330.TW', 'buy', 101, 100, 100, 1, 1, 0, 1, 1, 'filled')`,
    { id: `o${n}`, person },
  );
  raw.db.run(
    `INSERT INTO exchange_real_positions (id, person_id, code, leverage, qty, cost, margin, loan,
       opened_at, status) VALUES ($id, $person, '2330.TW', 1, 1, 100, 100, 0, 1, 'closed')`,
    { id: `p${n}`, person },
  );
  raw.db.run(
    `INSERT INTO exchange_real_fills (id, order_id, person_id, code, side, kind, position_id, leverage,
       qty, price, gross, fee, tax, carry, paid, shortfall, created_at)
     VALUES ($id, $order, $person, '2330.TW', 'buy', 'order', $pos, 1, 1, 1, 100, 1, 0, 0, 0, 0, 1)`,
    { id: `f${n}`, order: `o${n}`, pos: `p${n}`, person },
  );
  raw.db.run(
    "INSERT INTO exchange_marks (person_id, kind, code, at) VALUES ($person, 'watch', 'AAPL', 1)",
    { person },
  );
}

beforeEach(() => {
  raw = openTestDb({ identity: true, plugins: [economyLedgerSchema, exchangeSchema] });
  store = exchangeTables.open({ db: raw.db, events: raw.events } as never);
});

afterEach(() => raw.close());

describe("the exchange tables that stay", () => {
  it("a merge moves the absorbed person's rows, and their accounts become one", () => {
    traded("p-alice", 1);
    traded("p-bob", 2);
    expect(store.merge("p-alice", "p-bob").counts).toMatchObject({
      exchange_real_orders: 1,
      exchange_real_positions: 1,
      exchange_real_fills: 1,
      exchange_marks: 1,
      exchange_accounts: 1,
    });
    expect(count("exchange_real_fills", "person_id = 'p-alice'")).toBe(2);
    expect(count("exchange_real_orders", "request_key LIKE 'merged:%'")).toBe(1);
    // The same watch mark once; the older account, hidden from the boards if either was.
    expect(count("exchange_marks")).toBe(1);
    expect(raw.db.all("SELECT person_id, opened_at, hide_boards FROM exchange_accounts")).toEqual([
      { person_id: "p-alice", opened_at: 1001, hide_boards: 1 },
    ]);
    expect(store.merge("p-alice", "p-alice")).toEqual({ counts: {} });
  });

  it("keeps the rows when their person asks to be forgotten", () => {
    traded("p-alice", 1);
    expect(exchangeTables.forgetPerson?.(store, { person: "p-alice" } as never)).toMatchObject({
      declined: expect.any(String),
    });
    expect(count("exchange_real_orders")).toBe(1);
  });

  it("still lists its tables for the data page", () => {
    const tables = (exchangeTables.data ?? []).flatMap((c) => c.parts.map((p) => p.id));
    expect(tables).toContain("exchange_orders");
    expect(tables).toContain("exchange_accounts");
  });
});
