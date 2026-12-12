// Version 5 of the `exchange` plugin (`close`): the exchange is removed, and every member gets back,
// at cost, what they still had in it. The database is brought to version 4, filled the way the old
// code left it (the orders, positions and fills, and the economy's ledger rows they wrote), and
// migrated.

import { migrate } from "@miyoria/store";
import { openTestDb, type TestDb } from "@miyoria/store/testing";
import { afterEach, describe, expect, it } from "vitest";
import { exchangeSchema } from "../src/migrations.js";
import { economyLedgerSchema } from "./economy-ledger.js";

const economy = economyLedgerSchema;

const open: TestDb[] = [];
afterEach(() => {
  for (const t of open.splice(0)) t.close();
});

const T = 1_765_000_000_000_000;
let serial = 0;
/** A ULID-shaped id, distinct per call. */
const id = (tag: string) =>
  `01K${tag.padEnd(4, "0").slice(0, 4)}${String(++serial).padStart(19, "0")}`;

/** A database as version 4 left it, and helpers that write rows the way the old code did. */
function oldDatabase() {
  const t = openTestDb({
    identity: true,
    config: true,
    plugins: [economy, { ...exchangeSchema, migrations: exchangeSchema.migrations.slice(0, 4) }],
  });
  open.push(t);
  const db = t.db;
  let ts = T;
  const ledger = (
    person: string,
    delta: number,
    reason: string,
    ref: string | null,
    key: string,
  ) => {
    const row = id("L");
    ts += 1;
    db.run(
      `INSERT INTO economy_ledger (id, person_id, delta, reason, ref, idem_key, ts)
       VALUES ($row, $person, $delta, $reason, $ref, $key, $ts)`,
      { row, person, delta, reason, ref, key, ts },
    );
    return row;
  };
  const earn = (person: string, coins: number) => ledger(person, coins, "checkin", null, id("K"));

  /** A real buy as `RealDesk.place` charged it: `exchange_burn` (margin) and `exchange_fee`. */
  const realOrder = (
    person: string,
    o: { code: string; margin: number; fee: number; leverage?: number; status: string },
    wallet = person,
  ) => {
    const order = id("O");
    const leverage = o.leverage ?? 1;
    db.run(
      `INSERT INTO exchange_real_orders (id, person_id, platform, account_id, name, request_key, code,
         side, limit_price, coins, margin, exposure, fee, leverage, qty, position_id, placed_at,
         expires_at, status, why, ended_at)
       VALUES ($order, $person, 'discord', 'a', 'n', $order, $code, 'buy', NULL, $coins, $margin,
         $exposure, $fee, $leverage, 0, NULL, $ts, $ts, $status, NULL, NULL)`,
      {
        order,
        person,
        code: o.code,
        coins: o.margin + o.fee,
        margin: o.margin,
        exposure: o.margin * leverage,
        fee: o.fee,
        leverage,
        status: o.status,
        ts,
      },
    );
    const key = `exchange:order:${order}`;
    const burn = ledger(wallet, -o.margin, "exchange_burn", order, `${key}:exchange_burn`);
    ledger(wallet, -o.fee, "exchange_fee", order, `${key}:exchange_fee`);
    return { order, burn };
  };

  /** A real buy that filled: the order, its charge, the position and the buy fill. */
  const realPosition = (
    person: string,
    o: { code: string; margin: number; fee: number; leverage?: number; carry?: number },
    wallet = person,
  ) => {
    const { order, burn } = realOrder(person, { ...o, status: "filled" }, wallet);
    const position = id("P");
    const leverage = o.leverage ?? 1;
    const cost = o.margin * leverage;
    db.run(
      `INSERT INTO exchange_real_positions (id, person_id, code, leverage, qty, cost, margin, loan,
         carry, opened_at, status)
       VALUES ($position, $person, $code, $leverage, $qty, $cost, $margin, $loan, $carry, $ts, 'open')`,
      {
        position,
        person,
        code: o.code,
        leverage,
        qty: cost * 1000,
        cost,
        margin: o.margin,
        loan: cost - o.margin,
        carry: o.carry ?? 0,
        ts,
      },
    );
    db.run(
      `INSERT INTO exchange_real_fills (id, order_id, person_id, code, side, kind, position_id,
         leverage, qty, price, gross, fee, tax, carry, paid, shortfall, by, created_at)
       VALUES ($fill, $order, $person, $code, 'buy', 'order', $position, $leverage, $qty, 1000,
         $cost, $fee, 0, 0, 0, 0, NULL, $ts)`,
      {
        fill: id("F"),
        order,
        person,
        code: o.code,
        position,
        leverage,
        qty: cost * 1000,
        cost,
        fee: o.fee,
        ts,
      },
    );
    return { order, position, burn };
  };

  /**
   * A sale of part of a plain lot, as `onQuote` books it: the lot keeps its id with the cost and
   * margin left; the part sold is a position of its own, closed; the sale's fee is minted and
   * burned in one posting, and the rest is paid out.
   */
  const sellPart = (person: string, position: string, part: number, gross: number, fee: number) => {
    const lot = db.get("SELECT code, qty, cost FROM exchange_real_positions WHERE id = $position", {
      position,
    }) as { code: string; qty: number; cost: number };
    const qty = Math.floor((lot.qty * part) / lot.cost);
    db.run(
      `UPDATE exchange_real_positions SET cost = cost - $part, margin = margin - $part, qty = qty - $qty
       WHERE id = $position`,
      { part, qty, position },
    );
    const sold = id("P");
    db.run(
      `INSERT INTO exchange_real_positions (id, person_id, code, leverage, qty, cost, margin, loan,
         carry, opened_at, status, closed_at)
       VALUES ($sold, $person, $code, 1, $qty, $part, $part, 0, 0, $ts, 'closed', $ts)`,
      { sold, person, code: lot.code, qty, part, ts },
    );
    const fill = id("F");
    db.run(
      `INSERT INTO exchange_real_fills (id, order_id, person_id, code, side, kind, position_id,
         leverage, qty, price, gross, fee, tax, carry, paid, shortfall, by, created_at)
       VALUES ($fill, NULL, $person, $code, 'sell', 'order', $sold, 1, $qty, 1100, $gross, $fee, 0, 0,
         $paid, 0, NULL, $ts)`,
      { fill, person, code: lot.code, sold, qty, gross, fee, paid: gross - fee, ts },
    );
    ledger(person, fee, "exchange_mint", fill, `exchange:fill:${fill}:exchange_mint`);
    ledger(person, -fee, "exchange_fee", fill, `exchange:fill:${fill}:exchange_fee`);
    ledger(person, gross - fee, "exchange_mint", fill, `exchange:mint:${fill}:exchange_mint`);
  };

  /** A position sold whole (or liquidated), and what it paid. */
  const closeWhole = (person: string, position: string, status: string, paid: number) => {
    db.run(
      "UPDATE exchange_real_positions SET status = $status, closed_at = $ts WHERE id = $position",
      { status, ts, position },
    );
    const fill = id("F");
    if (paid > 0)
      ledger(person, paid, "exchange_mint", fill, `exchange:mint:${fill}:exchange_mint`);
  };

  /** A posting the old code wrote and had not posted yet. */
  const pending = (
    person: string,
    key: string,
    ref: string,
    entries: { reason: string; delta: number }[],
    covered: boolean,
  ) =>
    db.run(
      `INSERT INTO exchange_postings (key, person_id, entries, ref, covered, status, created_at)
       VALUES ($key, $person, $entries, $ref, $covered, 'pending', $ts)`,
      {
        key,
        person,
        ref,
        covered: covered ? 1 : 0,
        ts,
        entries: JSON.stringify(
          entries.map((e) => ({ reason: e.reason, delta: e.delta, key: `${key}:${e.reason}` })),
        ),
      },
    );

  const balance = (person: string) =>
    Number(
      db.get("SELECT COALESCE(SUM(delta), 0) AS n FROM economy_ledger WHERE person_id = $person", {
        person,
      })?.n,
    );
  const refunds = () =>
    db.all(
      `SELECT person_id, delta, ref, idem_key FROM economy_ledger WHERE reason = 'exchange_refund'
       ORDER BY person_id, ref`,
    );
  const run = () => migrate(db, [economy, exchangeSchema]).map((m) => m.name);
  return {
    t,
    db,
    ledger,
    earn,
    realOrder,
    realPosition,
    sellPart,
    closeWhole,
    pending,
    balance,
    refunds,
    run,
  };
}

describe("closing the exchange", () => {
  it("gives a plain position back at cost: its whole price and the buy's fee", () => {
    const d = oldDatabase();
    d.earn("alice", 1000);
    const { burn } = d.realPosition("alice", { code: "2330.TW", margin: 500, fee: 5 });
    expect(d.balance("alice")).toBe(495);

    expect(d.run()).toEqual(["close"]);

    expect(d.refunds()).toEqual([
      { person_id: "alice", delta: 505, ref: burn, idem_key: `refund:${burn}` },
    ]);
    expect(d.balance("alice")).toBe(1000);
    expect(
      d.db.get("SELECT status, closed_at IS NOT NULL AS closed FROM exchange_real_positions"),
    ).toEqual({ status: "closed", closed: 1 });
    // The house's own record says the same.
    expect(d.db.all("SELECT kind, person_id, code, amount FROM exchange_house_lines")).toEqual([
      { kind: "refund", person_id: "alice", code: "2330.TW", amount: 505 },
    ]);
  });

  it("gives a leveraged position back its own margin and fee, never the borrowed part", () => {
    const d = oldDatabase();
    d.earn("bob", 1000);
    // 2x: 300 of margin buys 600; the fee is 1% of 600. Carry built up but was never paid.
    const { burn } = d.realPosition("bob", {
      code: "AAPL",
      margin: 300,
      fee: 6,
      leverage: 2,
      carry: 4500,
    });
    expect(d.db.get("SELECT cost, margin, loan FROM exchange_real_positions")).toEqual({
      cost: 600,
      margin: 300,
      loan: 300,
    });
    expect(d.balance("bob")).toBe(694);

    d.run();

    expect(d.refunds()).toEqual([
      { person_id: "bob", delta: 306, ref: burn, idem_key: `refund:${burn}` },
    ]);
    expect(d.balance("bob")).toBe(1000);
  });

  it("gives a partly sold lot back only the part still held, and keeps what the sale paid", () => {
    const d = oldDatabase();
    d.earn("carol", 2000);
    const { position, burn } = d.realPosition("carol", { code: "0050.TW", margin: 1000, fee: 10 });
    // 400 of the 1000 sold for 450, its fee 5 burned: 445 paid.
    d.sellPart("carol", position, 400, 450, 5);
    expect(d.balance("carol")).toBe(2000 - 1010 + 445);

    d.run();

    // 600 still held, and 6 of the 10 fee (10 x 600 / 1000).
    expect(d.refunds()).toEqual([
      { person_id: "carol", delta: 606, ref: burn, idem_key: `refund:${burn}` },
    ]);
    expect(d.balance("carol")).toBe(2000 - 1010 + 445 + 606);
    // The part sold stays closed as it was; the lot is closed now.
    expect(d.db.all("SELECT cost, status FROM exchange_real_positions ORDER BY cost")).toEqual([
      { cost: 400, status: "closed" },
      { cost: 600, status: "closed" },
    ]);
  });

  it("rounds the fee of a part up, so a member never gets less than at cost", () => {
    const d = oldDatabase();
    d.earn("carol", 1000);
    const { position } = d.realPosition("carol", { code: "2317.TW", margin: 300, fee: 3 });
    d.sellPart("carol", position, 100, 100, 1);
    d.run();
    // 200 of 300 held: the fee left is 3 x 200 / 300 = 2 exactly.
    expect(d.refunds().map((r) => r.delta)).toEqual([202]);

    const e = oldDatabase();
    e.earn("dan", 1000);
    const odd = e.realPosition("dan", { code: "2317.TW", margin: 7, fee: 1 });
    e.sellPart("dan", odd.position, 3, 3, 1);
    e.run();
    // 4 of 7 held: the fee left is 4/7 of a coin, rounded up to 1.
    expect(e.refunds().map((r) => r.delta)).toEqual([5]);
  });

  it("gives back each thing a member holds: positions, buys still waiting, on any of their persons", () => {
    const d = oldDatabase();
    d.earn("dave", 3000);
    d.earn("dave-old", 500);
    const a = d.realPosition("dave", { code: "2330.TW", margin: 1000, fee: 10 });
    const b = d.realPosition("dave", { code: "NVDA", margin: 400, fee: 8, leverage: 2 });
    // A buy waiting for the open: its margin and fee are out of the wallet until it fills.
    const waiting = d.realOrder("dave", { code: "TSLA", margin: 200, fee: 2, status: "open" });
    // A position whose buy was charged to a person merged into dave since (the rows stay theirs).
    const merged = d.realPosition("dave", { code: "2454.TW", margin: 100, fee: 1 }, "dave-old");
    expect(d.balance("dave")).toBe(3000 - 1010 - 408 - 202);
    expect(d.balance("dave-old")).toBe(500 - 101);

    d.run();

    expect(
      d
        .refunds()
        .map((r) => [r.person_id, r.delta, r.ref])
        .sort((x, y) => String(x[2]).localeCompare(String(y[2]))),
    ).toEqual(
      [
        ["dave", 1010, a.burn],
        ["dave", 408, b.burn],
        ["dave", 202, waiting.burn],
        ["dave-old", 101, merged.burn],
      ].sort((x, y) => String(x[2]).localeCompare(String(y[2]))),
    );
    expect(d.balance("dave")).toBe(3000);
    expect(d.balance("dave-old")).toBe(500);
    expect(
      d.db.get("SELECT status, why FROM exchange_real_orders WHERE id = $o", { o: waiting.order }),
    ).toEqual({
      status: "cancelled",
      why: "closed",
    });
    expect(
      d.db.all("SELECT DISTINCT status FROM exchange_real_positions").map((r) => r.status),
    ).toEqual(["closed"]);
    // Each give-back is an `economy.posted` event, with the balance after it.
    const events = d.db
      .all("SELECT person_id, data FROM events WHERE type = 'economy.posted' ORDER BY seq")
      .map(
        (e) =>
          JSON.parse(String(e.data)) as {
            person_id: string;
            delta: number;
            reason: string;
            balance: number;
          },
      );
    expect(events).toHaveLength(4);
    expect(events.every((e) => e.reason === "exchange_refund")).toBe(true);
    expect(events.filter((e) => e.person_id === "dave").at(-1)?.balance).toBe(3000);
    expect(events.find((e) => e.person_id === "dave-old")?.balance).toBe(500);
  });

  it("gives nothing for what was closed already: sales and liquidations stay as they were", () => {
    const d = oldDatabase();
    d.earn("erin", 1000);
    const sold = d.realPosition("erin", { code: "2330.TW", margin: 500, fee: 5 });
    d.closeWhole("erin", sold.position, "closed", 560);
    const lost = d.realPosition("erin", { code: "AAPL", margin: 200, fee: 4, leverage: 2 });
    d.closeWhole("erin", lost.position, "liquidated", 30);
    // A buy that did not fill went back at the time.
    d.realOrder("erin", { code: "TSLA", margin: 100, fee: 1, status: "cancelled" });
    d.ledger("erin", 100, "exchange_burn_back", "x", "exchange:refund:x:exchange_burn_back");
    d.ledger("erin", 1, "exchange_fee_back", "x", "exchange:refund:x:exchange_fee_back");
    const before = d.balance("erin");
    expect(before).toBe(1000 - 505 + 560 - 204 + 30);

    d.run();

    expect(d.refunds()).toEqual([]);
    expect(d.balance("erin")).toBe(before);
    expect(d.db.all("SELECT 1 FROM exchange_house_lines")).toEqual([]);
  });

  it("settles a buy still being charged by whether its charge went through", () => {
    const d = oldDatabase();
    d.earn("fay", 1000);
    // Charged, but Core stopped before the order was marked open.
    const charged = d.realOrder("fay", {
      code: "2330.TW",
      margin: 300,
      fee: 3,
      status: "charging",
    });
    d.pending(
      "fay",
      `exchange:order:${charged.order}`,
      charged.order,
      [
        { reason: "exchange_burn", delta: -300 },
        { reason: "exchange_fee", delta: -3 },
      ],
      true,
    );
    // Not charged: no ledger rows (so the order is written by hand here).
    d.db.run(
      `INSERT INTO exchange_real_orders (id, person_id, platform, account_id, name, request_key, code,
         side, coins, margin, exposure, fee, leverage, qty, placed_at, expires_at, status)
       VALUES ('01KNOTCHARGED000000000000A', 'fay', 'discord', 'a', 'n', 'k2', 'AAPL', 'buy', 101, 100,
         100, 1, 1, 0, 1, 1, 'charging')`,
    );
    d.pending(
      "fay",
      "exchange:order:01KNOTCHARGED000000000000A",
      "01KNOTCHARGED000000000000A",
      [
        { reason: "exchange_burn", delta: -100 },
        { reason: "exchange_fee", delta: -1 },
      ],
      true,
    );
    expect(d.balance("fay")).toBe(697);

    d.run();

    expect(d.refunds().map((r) => [r.delta, r.ref])).toEqual([[303, charged.burn]]);
    expect(d.balance("fay")).toBe(1000);
    expect(d.db.all("SELECT id, status FROM exchange_real_orders ORDER BY id")).toEqual([
      { id: "01KNOTCHARGED000000000000A", status: "void" },
      { id: charged.order, status: "cancelled" },
    ]);
    expect(
      Object.fromEntries(
        d.db.all("SELECT key, status FROM exchange_postings").map((r) => [r.key, r.status]),
      ),
    ).toEqual({
      [`exchange:order:${charged.order}`]: "posted",
      "exchange:order:01KNOTCHARGED000000000000A": "short",
    });
  });

  it("pays what the outbox still owed, and takes no loss still waiting", () => {
    const d = oldDatabase();
    d.earn("gus", 1000);
    // A sale that filled: its proceeds were still waiting to be posted.
    d.pending(
      "gus",
      "exchange:mint:01KSALE0000000000000000001",
      "01KSALE0000000000000000001",
      [{ reason: "exchange_mint", delta: 480 }],
      false,
    );
    // A cancelled buy whose give-back was still waiting.
    d.pending(
      "gus",
      "exchange:refund:01KBUY00000000000000000001",
      "01KBUY00000000000000000001",
      [
        { reason: "exchange_burn_back", delta: 50 },
        { reason: "exchange_fee_back", delta: 1 },
      ],
      false,
    );
    // A loss past the margin not yet taken from the wallet.
    d.pending(
      "gus",
      "exchange:loss:01KLOSS0000000000000000001",
      "01KLOSS0000000000000000001",
      [{ reason: "exchange_loss", delta: -70 }],
      true,
    );

    d.run();

    expect(
      d.db.all(
        "SELECT delta, reason, ref, idem_key FROM economy_ledger WHERE person_id = 'gus' AND reason != 'checkin' ORDER BY idem_key",
      ),
    ).toEqual([
      {
        delta: 480,
        reason: "exchange_mint",
        ref: "01KSALE0000000000000000001",
        idem_key: "exchange:mint:01KSALE0000000000000000001:exchange_mint",
      },
      {
        delta: 50,
        reason: "exchange_burn_back",
        ref: "01KBUY00000000000000000001",
        idem_key: "exchange:refund:01KBUY00000000000000000001:exchange_burn_back",
      },
      {
        delta: 1,
        reason: "exchange_fee_back",
        ref: "01KBUY00000000000000000001",
        idem_key: "exchange:refund:01KBUY00000000000000000001:exchange_fee_back",
      },
    ]);
    expect(d.balance("gus")).toBe(1000 + 480 + 51);
    // Every new row has a well-formed id and its event.
    for (const r of d.db.all(
      "SELECT id FROM economy_ledger WHERE person_id = 'gus' AND reason != 'checkin'",
    ))
      expect(String(r.id)).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(d.db.all("SELECT 1 FROM events WHERE type = 'economy.posted'")).toHaveLength(3);
    expect(
      Object.fromEntries(
        d.db
          .all("SELECT key, status FROM exchange_postings")
          .map((r) => [String(r.key).split(":")[1], r.status]),
      ),
    ).toEqual({ mint: "posted", refund: "posted", loss: "short" });
    expect(d.db.all("SELECT kind, person_id, amount FROM exchange_house_lines")).toEqual([
      { kind: "writeoff", person_id: "gus", amount: 70 },
    ]);
  });

  it("gives back the old local market's positions and orders, and pays what its vault owed", () => {
    const d = oldDatabase();
    d.earn("hal", 1000);
    const order = (status: string, margin: number, fee: number) => {
      const o = id("O");
      d.db.run(
        `INSERT INTO exchange_orders (id, person_id, platform, account_id, name, request_key, company,
           side, kind, coins, margin, exposure, fee, leverage, qty, placed_round, expires_day, status,
           created_at)
         VALUES ($o, 'hal', 'discord', 'a', 'n', $o, 'RICE', 'buy', 'market', $coins, $margin,
           $margin, $fee, 1, 0, 1, 1, $status, 1)`,
        { o, coins: margin + fee, margin, fee, status },
      );
      const burn = d.ledger("hal", -margin, "exchange_in", o, `exchange:order:${o}:exchange_in`);
      d.ledger("hal", -fee, "exchange_fee", o, `exchange:order:${o}:exchange_fee`);
      return { o, burn };
    };
    const held = order("filled", 200, 2);
    d.db.run(
      `INSERT INTO exchange_positions (id, person_id, company, leverage, qty, cost, margin, loan, day,
         round, status, created_at) VALUES ('01KPOS000000000000000000HL', 'hal', 'RICE', 1, 10, 200, 200, 0, 1, 1, 'open', 1)`,
    );
    d.db.run(
      `INSERT INTO exchange_fills (id, order_id, person_id, company, side, kind, position_id, leverage,
         qty, price, gross, fee, tax, carry, paid, vault, round, created_at)
       VALUES ('01KFILL00000000000000000HL', $o, 'hal', 'RICE', 'buy', 'order', '01KPOS000000000000000000HL',
         1, 10, 2000, 200, 2, 0, 0, 0, 200, 1, 1)`,
      { o: held.o },
    );
    const waiting = order("open", 50, 1);
    d.db.run(
      `INSERT INTO exchange_state (id, seed, market, vault, owed, created_at, updated_at)
       VALUES (1, 's', '{}', 0, $owed, 1, 1)`,
      {
        owed: JSON.stringify([
          {
            id: "01KOWED0000000000000000001",
            person: "hal",
            position: "x",
            company: "WHLE",
            gross: 90,
            fee: 1,
            tax: 0,
            carry: 2,
            round: 3,
          },
        ]),
      },
    );
    expect(d.balance("hal")).toBe(1000 - 202 - 51);

    d.run();

    expect(d.refunds().map((r) => [r.delta, r.ref])).toEqual(
      [
        [202, held.burn],
        [51, waiting.burn],
      ].sort((x, y) => String(x[1]).localeCompare(String(y[1]))),
    );
    // The liquidation's 90 is paid as the vault would have, with its 3 burned.
    expect(d.balance("hal")).toBe(1000 + 90 - 3);
    expect(d.db.get("SELECT owed FROM exchange_state")).toEqual({ owed: "[]" });
    expect(d.db.get("SELECT status FROM exchange_positions")).toEqual({ status: "closed" });
    expect(d.db.get("SELECT status FROM exchange_orders WHERE id = $o", { o: waiting.o })).toEqual({
      status: "cancelled",
    });
  });

  it("pays nothing the second time", () => {
    const d = oldDatabase();
    d.earn("ivy", 1000);
    d.realPosition("ivy", { code: "2330.TW", margin: 500, fee: 5 });
    d.realOrder("ivy", { code: "AAPL", margin: 100, fee: 1, status: "open" });
    d.pending(
      "ivy",
      "exchange:mint:01KSALE0000000000000000009",
      "01KSALE0000000000000000009",
      [{ reason: "exchange_mint", delta: 40 }],
      false,
    );
    d.run();
    expect(d.balance("ivy")).toBe(1040);
    const rows = d.db.all("SELECT COUNT(*) AS n FROM economy_ledger")[0]?.n;
    const events = d.db.all("SELECT COUNT(*) AS n FROM events")[0]?.n;

    // The runner applies it once; the SQL itself run again finds nothing either.
    expect(d.run()).toEqual([]);
    const close = exchangeSchema.migrations.find((m) => m.name === "close");
    d.db.exec(close?.sql ?? "");

    expect(d.balance("ivy")).toBe(1040);
    expect(d.db.all("SELECT COUNT(*) AS n FROM economy_ledger")[0]?.n).toBe(rows);
    expect(d.db.all("SELECT COUNT(*) AS n FROM events")[0]?.n).toBe(events);
  });

  it("does nothing on a database that never had the exchange", () => {
    const t = openTestDb({ identity: true, config: true, plugins: [economy] });
    open.push(t);
    t.db.run(
      `INSERT INTO economy_ledger (id, person_id, delta, reason, ref, idem_key, ts)
       VALUES ('01KJUST0000000000000000001', 'joy', 70, 'checkin', NULL, 'c', 1)`,
    );
    expect(migrate(t.db, [economy, exchangeSchema]).map((m) => m.name)).toEqual([
      "init",
      "real",
      "names_and_closes",
      "local_days",
      "close",
    ]);
    expect(t.db.all("SELECT person_id, delta FROM economy_ledger")).toEqual([
      { person_id: "joy", delta: 70 },
    ]);
    expect(t.db.all("SELECT 1 FROM events WHERE type = 'economy.posted'")).toEqual([]);
  });
});
