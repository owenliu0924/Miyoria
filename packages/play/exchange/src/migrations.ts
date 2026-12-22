// The `exchange` plugin's migrations (docs/archive/design/v5-data.md §3.2, exchange.md §11).
//
// Generated from the Drizzle tables in `schema.ts` with `pnpm --filter @miyoria/store schema:sql
// exchange` (drizzle-kit, plus `STRICT`) and never edited after they are released: the runner
// refuses a database whose recorded checksum differs. The store's drift test proves the migrated
// database and the Drizzle tables agree.

import type { PluginSchema } from "@miyoria/store";

const INIT = `CREATE TABLE \`exchange_accounts\` (
	\`person_id\` text PRIMARY KEY,
	\`opened_at\` integer NOT NULL,
	\`leverage_at\` integer,
	\`hide_boards\` integer DEFAULT false NOT NULL,
	\`show_holdings\` integer DEFAULT false NOT NULL,
	\`updated_at\` integer NOT NULL
) STRICT;

CREATE TABLE \`exchange_fills\` (
	\`id\` text PRIMARY KEY,
	\`order_id\` text,
	\`person_id\` text NOT NULL,
	\`company\` text NOT NULL,
	\`side\` text NOT NULL,
	\`kind\` text NOT NULL,
	\`position_id\` text,
	\`leverage\` integer NOT NULL,
	\`qty\` integer NOT NULL,
	\`price\` integer NOT NULL,
	\`gross\` integer NOT NULL,
	\`fee\` integer NOT NULL,
	\`tax\` integer NOT NULL,
	\`carry\` integer NOT NULL,
	\`paid\` integer NOT NULL,
	\`vault\` integer NOT NULL,
	\`round\` integer NOT NULL,
	\`by\` text,
	\`created_at\` integer NOT NULL,
	CONSTRAINT "exchange_fills_kind_check" CHECK("kind" IN ('order', 'liquidation', 'admin', 'owed')),
	CONSTRAINT "exchange_fills_paid_check" CHECK("paid" >= 0)
) STRICT;

CREATE TABLE \`exchange_news\` (
	\`id\` text PRIMARY KEY,
	\`round\` integer NOT NULL,
	\`day\` integer NOT NULL,
	\`company\` text,
	\`kind\` text NOT NULL,
	\`direction\` text NOT NULL,
	\`size\` text NOT NULL,
	\`move\` real NOT NULL,
	\`headline\` text,
	\`body\` text,
	\`worded_by\` text,
	\`created_at\` integer NOT NULL,
	\`worded_at\` integer,
	CONSTRAINT "exchange_news_kind_check" CHECK("kind" IN ('event', 'earnings'))
) STRICT;

CREATE TABLE \`exchange_notices\` (
	\`id\` text PRIMARY KEY,
	\`person_id\` text NOT NULL,
	\`kind\` text NOT NULL,
	\`position_id\` text,
	\`order_id\` text,
	\`round\` integer NOT NULL,
	\`text\` text NOT NULL,
	\`created_at\` integer NOT NULL,
	\`sent_at\` integer
) STRICT;

CREATE TABLE \`exchange_orders\` (
	\`id\` text PRIMARY KEY,
	\`person_id\` text NOT NULL,
	\`platform\` text NOT NULL,
	\`account_id\` text NOT NULL,
	\`name\` text NOT NULL,
	\`request_key\` text NOT NULL,
	\`company\` text NOT NULL,
	\`side\` text NOT NULL,
	\`kind\` text NOT NULL,
	\`limit_price\` integer,
	\`coins\` integer NOT NULL,
	\`margin\` integer NOT NULL,
	\`exposure\` integer NOT NULL,
	\`fee\` integer NOT NULL,
	\`leverage\` integer NOT NULL,
	\`qty\` integer NOT NULL,
	\`position_id\` text,
	\`placed_round\` integer NOT NULL,
	\`expires_day\` integer NOT NULL,
	\`status\` text NOT NULL,
	\`why\` text,
	\`fill_id\` text,
	\`created_at\` integer NOT NULL,
	\`ended_at\` integer,
	CONSTRAINT "exchange_orders_status_check" CHECK("status" IN ('charging', 'open', 'filled', 'cancelled', 'expired', 'void')),
	CONSTRAINT "exchange_orders_side_check" CHECK("side" IN ('buy', 'sell')),
	CONSTRAINT "exchange_orders_kind_check" CHECK("kind" IN ('market', 'limit')),
	CONSTRAINT "exchange_orders_amount_check" CHECK("coins" >= 0 AND "margin" >= 0 AND "fee" >= 0 AND "qty" >= 0 AND "leverage" >= 1)
) STRICT;

CREATE TABLE \`exchange_positions\` (
	\`id\` text PRIMARY KEY,
	\`person_id\` text NOT NULL,
	\`company\` text NOT NULL,
	\`leverage\` integer NOT NULL,
	\`qty\` integer NOT NULL,
	\`cost\` integer NOT NULL,
	\`margin\` integer NOT NULL,
	\`loan\` integer NOT NULL,
	\`carry\` integer DEFAULT 0 NOT NULL,
	\`day\` integer NOT NULL,
	\`round\` integer NOT NULL,
	\`warned_half\` integer,
	\`warned_near\` integer,
	\`status\` text NOT NULL,
	\`closed_round\` integer,
	\`created_at\` integer NOT NULL,
	\`closed_at\` integer,
	CONSTRAINT "exchange_positions_status_check" CHECK("status" IN ('open', 'closed', 'liquidated')),
	CONSTRAINT "exchange_positions_amount_check" CHECK("qty" >= 0 AND "cost" >= 0 AND "margin" >= 0 AND "loan" >= 0 AND "carry" >= 0)
) STRICT;

CREATE TABLE \`exchange_postings\` (
	\`key\` text PRIMARY KEY,
	\`person_id\` text NOT NULL,
	\`entries\` text NOT NULL,
	\`ref\` text NOT NULL,
	\`covered\` integer NOT NULL,
	\`status\` text NOT NULL,
	\`created_at\` integer NOT NULL,
	\`posted_at\` integer,
	CONSTRAINT "exchange_postings_status_check" CHECK("status" IN ('pending', 'posted', 'short'))
) STRICT;

CREATE TABLE \`exchange_rounds\` (
	\`round\` integer PRIMARY KEY,
	\`day\` integer NOT NULL,
	\`due_at\` integer NOT NULL,
	\`status\` text NOT NULL,
	\`fish\` real NOT NULL,
	\`level\` real,
	\`vault\` integer NOT NULL,
	\`obligations\` real NOT NULL,
	\`burned\` integer NOT NULL,
	\`volume\` integer NOT NULL,
	\`breaker\` integer DEFAULT false NOT NULL,
	\`prices\` text NOT NULL,
	\`settled_at\` integer NOT NULL,
	CONSTRAINT "exchange_rounds_status_check" CHECK("status" IN ('held', 'skipped', 'halted', 'paused'))
) STRICT;

CREATE TABLE \`exchange_state\` (
	\`id\` integer PRIMARY KEY,
	\`seed\` text NOT NULL,
	\`market\` text NOT NULL,
	\`vault\` integer NOT NULL,
	\`burned\` integer DEFAULT 0 NOT NULL,
	\`held_day\` integer,
	\`owed\` text DEFAULT '[]' NOT NULL,
	\`paused\` integer DEFAULT false NOT NULL,
	\`paused_by\` text,
	\`created_at\` integer NOT NULL,
	\`updated_at\` integer NOT NULL,
	CONSTRAINT "exchange_state_one" CHECK("id" = 1),
	CONSTRAINT "exchange_state_vault_check" CHECK("vault" >= 0 AND "burned" >= 0)
) STRICT;

CREATE TABLE \`exchange_vault\` (
	\`id\` integer PRIMARY KEY AUTOINCREMENT,
	\`round\` integer NOT NULL,
	\`kind\` text NOT NULL,
	\`amount\` integer NOT NULL,
	\`balance\` integer NOT NULL,
	\`ref\` text NOT NULL,
	\`at\` integer NOT NULL,
	CONSTRAINT "exchange_vault_balance_check" CHECK("balance" >= 0),
	CONSTRAINT "exchange_vault_kind_check" CHECK("kind" IN ('buy', 'sell', 'burn', 'owed', 'margin', 'admin'))
) STRICT;

CREATE TABLE \`exchange_words\` (
	\`key\` text PRIMARY KEY,
	\`kind\` text NOT NULL,
	\`day\` integer NOT NULL,
	\`text\` text NOT NULL,
	\`by\` text NOT NULL,
	\`data\` text,
	\`created_at\` integer NOT NULL,
	\`posted_at\` integer
) STRICT;

CREATE INDEX \`exchange_fills_person_idx\` ON \`exchange_fills\` (\`person_id\`,\`created_at\`);

CREATE INDEX \`exchange_fills_round_idx\` ON \`exchange_fills\` (\`round\`);

CREATE INDEX \`exchange_news_company_idx\` ON \`exchange_news\` (\`company\`,\`round\`);

CREATE INDEX \`exchange_news_round_idx\` ON \`exchange_news\` (\`round\`);

CREATE INDEX \`exchange_notices_person_idx\` ON \`exchange_notices\` (\`person_id\`,\`created_at\`);

CREATE INDEX \`exchange_notices_sent_idx\` ON \`exchange_notices\` (\`sent_at\`,\`created_at\`);

CREATE UNIQUE INDEX \`exchange_orders_key_idx\` ON \`exchange_orders\` (\`person_id\`,\`request_key\`);

CREATE INDEX \`exchange_orders_status_idx\` ON \`exchange_orders\` (\`status\`,\`created_at\`);

CREATE INDEX \`exchange_orders_person_idx\` ON \`exchange_orders\` (\`person_id\`,\`created_at\`);

CREATE INDEX \`exchange_positions_person_idx\` ON \`exchange_positions\` (\`person_id\`,\`status\`);

CREATE INDEX \`exchange_positions_status_idx\` ON \`exchange_positions\` (\`status\`,\`company\`);

CREATE INDEX \`exchange_postings_status_idx\` ON \`exchange_postings\` (\`status\`,\`created_at\`);

CREATE INDEX \`exchange_rounds_day_idx\` ON \`exchange_rounds\` (\`day\`);

CREATE INDEX \`exchange_vault_round_idx\` ON \`exchange_vault\` (\`round\`);

CREATE INDEX \`exchange_words_day_idx\` ON \`exchange_words\` (\`day\`);
`;

/**
 * Version 2 (owner 2026-11-21, real prices): the house's state, the last good quotes and their
 * history, the instruments people looked up, the real orders, positions and fills, and the
 * house's own lines. Written the way drizzle-kit generates new
 * tables (`createSql` over these tables alone: `schema:sql` asks to confirm new tables of a plugin
 * that has migrations); the drift test checks it.
 */
const REAL = `CREATE TABLE \`exchange_house\` (
	\`id\` integer PRIMARY KEY,
	\`state\` text NOT NULL,
	\`updated_at\` integer NOT NULL,
	CONSTRAINT "exchange_house_one" CHECK("id" = 1)
) STRICT;

CREATE TABLE \`exchange_house_lines\` (
	\`id\` integer PRIMARY KEY AUTOINCREMENT,
	\`day\` integer NOT NULL,
	\`kind\` text NOT NULL,
	\`person_id\` text NOT NULL,
	\`code\` text NOT NULL,
	\`amount\` integer NOT NULL,
	\`ref\` text NOT NULL,
	\`at\` integer NOT NULL,
	CONSTRAINT "exchange_house_lines_kind_check" CHECK("kind" IN ('burn', 'mint', 'fee', 'loss', 'refund', 'escrow', 'release', 'writeoff'))
) STRICT;

CREATE TABLE \`exchange_instruments\` (
	\`code\` text PRIMARY KEY,
	\`market\` text NOT NULL,
	\`name\` text NOT NULL,
	\`exchange\` text NOT NULL,
	\`type\` text NOT NULL,
	\`currency\` text NOT NULL,
	\`provider\` text NOT NULL,
	\`status\` text NOT NULL,
	\`reason\` text,
	\`added_at\` integer NOT NULL,
	\`added_by\` text,
	\`last_quote_at\` integer,
	\`missing_days\` integer DEFAULT 0 NOT NULL,
	\`last_viewed_at\` integer,
	\`updated_at\` integer NOT NULL,
	CONSTRAINT "exchange_instruments_status_check" CHECK("status" IN ('active', 'blocked', 'paused', 'suspended', 'removed')),
	CONSTRAINT "exchange_instruments_market_check" CHECK("market" IN ('tw', 'us', 'crypto', 'local'))
) STRICT;

CREATE TABLE \`exchange_marks\` (
	\`person_id\` text NOT NULL,
	\`kind\` text NOT NULL,
	\`code\` text NOT NULL,
	\`at\` integer NOT NULL,
	CONSTRAINT \`exchange_marks_pk\` PRIMARY KEY(\`person_id\`, \`kind\`, \`code\`),
	CONSTRAINT "exchange_marks_kind_check" CHECK("kind" IN ('watch', 'view'))
) STRICT;

CREATE TABLE \`exchange_quote_ticks\` (
	\`code\` text NOT NULL,
	\`at\` integer NOT NULL,
	\`price\` real NOT NULL,
	CONSTRAINT \`exchange_quote_ticks_pk\` PRIMARY KEY(\`code\`, \`at\`)
) STRICT;

CREATE TABLE \`exchange_quotes\` (
	\`code\` text PRIMARY KEY,
	\`price\` real NOT NULL,
	\`at\` integer NOT NULL,
	\`prev_close\` real,
	\`refused\` integer DEFAULT 0 NOT NULL,
	\`last_refusal\` text,
	\`updated_at\` integer NOT NULL
) STRICT;

CREATE TABLE \`exchange_real_fills\` (
	\`id\` text PRIMARY KEY,
	\`order_id\` text,
	\`person_id\` text NOT NULL,
	\`code\` text NOT NULL,
	\`side\` text NOT NULL,
	\`kind\` text NOT NULL,
	\`position_id\` text,
	\`leverage\` real NOT NULL,
	\`qty\` integer NOT NULL,
	\`price\` real NOT NULL,
	\`gross\` integer NOT NULL,
	\`fee\` integer NOT NULL,
	\`tax\` integer NOT NULL,
	\`carry\` integer NOT NULL,
	\`paid\` integer NOT NULL,
	\`shortfall\` integer NOT NULL,
	\`by\` text,
	\`created_at\` integer NOT NULL,
	CONSTRAINT "exchange_real_fills_paid_check" CHECK("paid" >= 0 AND "shortfall" >= 0)
) STRICT;

CREATE TABLE \`exchange_real_orders\` (
	\`id\` text PRIMARY KEY,
	\`person_id\` text NOT NULL,
	\`platform\` text NOT NULL,
	\`account_id\` text NOT NULL,
	\`name\` text NOT NULL,
	\`request_key\` text NOT NULL,
	\`code\` text NOT NULL,
	\`side\` text NOT NULL,
	\`limit_price\` real,
	\`coins\` integer NOT NULL,
	\`margin\` integer NOT NULL,
	\`exposure\` integer NOT NULL,
	\`fee\` integer NOT NULL,
	\`leverage\` real NOT NULL,
	\`qty\` integer NOT NULL,
	\`position_id\` text,
	\`placed_at\` integer NOT NULL,
	\`expires_at\` integer NOT NULL,
	\`status\` text NOT NULL,
	\`why\` text,
	\`ended_at\` integer,
	CONSTRAINT "exchange_real_orders_status_check" CHECK("status" IN ('charging', 'open', 'filled', 'cancelled', 'expired', 'void')),
	CONSTRAINT "exchange_real_orders_amount_check" CHECK("coins" >= 0 AND "margin" >= 0 AND "fee" >= 0 AND "qty" >= 0 AND "leverage" >= 1)
) STRICT;

CREATE TABLE \`exchange_real_positions\` (
	\`id\` text PRIMARY KEY,
	\`person_id\` text NOT NULL,
	\`code\` text NOT NULL,
	\`leverage\` real NOT NULL,
	\`qty\` integer NOT NULL,
	\`cost\` integer NOT NULL,
	\`margin\` integer NOT NULL,
	\`loan\` integer NOT NULL,
	\`carry\` integer DEFAULT 0 NOT NULL,
	\`opened_at\` integer NOT NULL,
	\`warned_half\` integer,
	\`warned_near\` integer,
	\`status\` text NOT NULL,
	\`closed_at\` integer,
	CONSTRAINT "exchange_real_positions_status_check" CHECK("status" IN ('open', 'closed', 'liquidated')),
	CONSTRAINT "exchange_real_positions_amount_check" CHECK("qty" >= 0 AND "cost" >= 0 AND "margin" >= 0 AND "loan" >= 0 AND "carry" >= 0)
) STRICT;

CREATE INDEX \`exchange_house_lines_day_idx\` ON \`exchange_house_lines\` (\`day\`,\`kind\`);

CREATE INDEX \`exchange_instruments_status_idx\` ON \`exchange_instruments\` (\`status\`);

CREATE INDEX \`exchange_marks_kind_idx\` ON \`exchange_marks\` (\`kind\`,\`at\`);

CREATE INDEX \`exchange_real_fills_person_idx\` ON \`exchange_real_fills\` (\`person_id\`,\`created_at\`);

CREATE INDEX \`exchange_real_fills_created_idx\` ON \`exchange_real_fills\` (\`created_at\`);

CREATE UNIQUE INDEX \`exchange_real_orders_key_idx\` ON \`exchange_real_orders\` (\`person_id\`,\`request_key\`);

CREATE INDEX \`exchange_real_orders_status_idx\` ON \`exchange_real_orders\` (\`status\`,\`code\`);

CREATE INDEX \`exchange_real_orders_person_idx\` ON \`exchange_real_orders\` (\`person_id\`,\`placed_at\`);

CREATE INDEX \`exchange_real_positions_person_idx\` ON \`exchange_real_positions\` (\`person_id\`,\`status\`);

CREATE INDEX \`exchange_real_positions_status_idx\` ON \`exchange_real_positions\` (\`status\`,\`code\`);
`;

/**
 * Version 3 (2026-11-22, after the first live start): the owner's display name of a ticker, and the
 * provider's previous close fetched while its market is closed (shown, never traded at).
 */
const NAMES_AND_CLOSES = `ALTER TABLE \`exchange_instruments\` ADD \`name_override\` text;
ALTER TABLE \`exchange_instruments\` ADD \`close_price\` real;
ALTER TABLE \`exchange_instruments\` ADD \`close_prev\` real;
ALTER TABLE \`exchange_instruments\` ADD \`close_at\` integer;
`;

/**
 * Version 4 (2026-11-22, the local stocks tick every minute): a local stock's older days rolled up
 * from its ticks, one bar a day; the ticks themselves stay where they were.
 */
const LOCAL_DAYS = `CREATE TABLE \`exchange_local_days\` (
	\`code\` text NOT NULL,
	\`day\` integer NOT NULL,
	\`first_at\` integer NOT NULL,
	\`last_at\` integer NOT NULL,
	\`open\` real NOT NULL,
	\`high\` real NOT NULL,
	\`low\` real NOT NULL,
	\`close\` real NOT NULL,
	\`ref\` real NOT NULL,
	\`ticks\` integer NOT NULL,
	CONSTRAINT \`exchange_local_days_pk\` PRIMARY KEY(\`code\`, \`day\`)
) STRICT;
`;

// ---- version 5 (2026-12): the exchange is removed, and what members still had in it goes back ----

/** Microseconds since the epoch, whole seconds (as the economy's retiring migrations write). */
const NOW = "CAST(strftime('%s', 'now') AS INTEGER) * 1000000";
/** The Taipei day number, as the house's lines count days. */
const DAY = "CAST((CAST(strftime('%s', 'now') AS INTEGER) + 28800) / 86400 AS INTEGER)";
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** A new ULID per row: now in milliseconds, then 16 random hex digits (hex is Crockford too). */
const NEW_ID = `(${Array.from(
  { length: 10 },
  (_, i) =>
    `substr('${CROCKFORD}', ((CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) >> ${45 - 5 * i}) & 31) + 1, 1)`,
).join(" || ")} || substr(hex(randomblob(8)), 1, 16))`;

/**
 * The ledger rows that paid for buys: `reason` is the stake's row (`exchange_burn` on the real
 * side, `exchange_in` on the old local market), keyed `exchange:order:<order>:<reason>`; `fee` is
 * what the same posting burned as `exchange_fee` (same wallet, its own key).
 */
const charges = (reason: string) => `(SELECT b.id AS charge, b.person_id AS person_id,
    -b.delta AS stake, b.idem_key AS idem_key,
    COALESCE((SELECT -f.delta FROM economy_ledger f WHERE f.person_id = b.person_id
      AND f.idem_key = substr(b.idem_key, 1, length(b.idem_key) - ${reason.length}) || 'exchange_fee'), 0) AS fee
  FROM economy_ledger b
  WHERE b.reason = '${reason}' AND b.delta < 0 AND b.idem_key LIKE 'exchange:order:%')`;

/** The fee of the part of a buy still held: the order's fee times the share of its cost left, rounded up. */
const feeLeft =
  "CASE WHEN o.exposure > 0 THEN MIN(c.fee, (c.fee * p.cost + o.exposure - 1) / o.exposure) ELSE c.fee END";

/**
 * Version 5 (2026-12, the exchange is removed): every member gets back, at cost, what they still
 * had in it; nothing realized is undone, and no row is deleted.
 *
 * - An open position (real, or of the old local market): its stake still held (`margin`: a plain
 *   buy's whole cost, a leveraged buy's own margin and never the borrowed part, less what a
 *   partial sale already took) plus the buy's fee for that part (the order's fee times the cost
 *   left over the cost bought, rounded up). The carry was never paid and is not counted.
 * - A buy order not yet filled (open, or charging with its charge in the ledger): its margin and
 *   fee, whole. One still charging whose charge never went through is void; nothing left.
 * - What the old local market's vault still owed for liquidations, and every payout still in the
 *   outbox (`exchange_postings`, pending: a sale, a liquidation's rest, an order given back): posted
 *   now, as the exchange would have, with its own reasons and keys. A loss past the margin still
 *   waiting to be taken from a wallet is not taken: it is written off (the house's line).
 *
 * Each give-back is one `exchange_refund` row (the economy reads it as a refund of its `ref`)
 * against the ledger row that paid for the buy, keyed `refund:<that row>`, so it can never be paid
 * twice, with its `economy.posted` event. The positions and orders given back are closed and
 * cancelled (`why` = `closed`), the real ones with the house's `refund` line, so the book stays
 * true and a second run finds nothing. On a database without any of this, nothing happens.
 */
const CLOSE = `INSERT INTO exchange_postings (key, person_id, entries, ref, covered, status, created_at)
SELECT 'exchange:owed:' || json_extract(o.value, '$.id'), json_extract(o.value, '$.person'),
  json_array(
    json_object('reason', 'exchange_out', 'delta', json_extract(o.value, '$.gross'),
      'key', 'exchange:owed:' || json_extract(o.value, '$.id') || ':exchange_out'),
    json_object('reason', 'exchange_fee',
      'delta', -(json_extract(o.value, '$.fee') + json_extract(o.value, '$.tax') + json_extract(o.value, '$.carry')),
      'key', 'exchange:owed:' || json_extract(o.value, '$.id') || ':exchange_fee')),
  json_extract(o.value, '$.id'), 0, 'pending', ${NOW}
FROM exchange_state s, json_each(s.owed) o
WHERE json_extract(o.value, '$.gross') > 0
ON CONFLICT (key) DO NOTHING;

UPDATE exchange_state SET owed = '[]', updated_at = ${NOW} WHERE owed != '[]';

INSERT INTO economy_ledger (id, person_id, delta, reason, ref, idem_key, ts)
SELECT ${NEW_ID}, p.person_id, CAST(json_extract(e.value, '$.delta') AS INTEGER),
  json_extract(e.value, '$.reason'), p.ref, json_extract(e.value, '$.key'), ${NOW}
FROM exchange_postings p, json_each(p.entries) e
WHERE p.status = 'pending' AND p.covered = 0 AND json_extract(e.value, '$.delta') != 0
  AND NOT EXISTS (SELECT 1 FROM economy_ledger x WHERE x.person_id = p.person_id
    AND x.idem_key = json_extract(e.value, '$.key'))
ORDER BY p.created_at, p.key, e.key;

CREATE TEMP TABLE exchange_close_held (
	charge text PRIMARY KEY,
	person_id text NOT NULL,
	amount integer NOT NULL,
	book text NOT NULL,
	code text NOT NULL,
	order_id text NOT NULL,
	position_id text
);

INSERT OR IGNORE INTO exchange_close_held (charge, person_id, amount, book, code, order_id, position_id)
SELECT c.charge, c.person_id, p.margin + ${feeLeft}, 'real', p.code, o.id, p.id
FROM exchange_real_positions p
JOIN exchange_real_orders o ON o.id = (SELECT f.order_id FROM exchange_real_fills f
  WHERE f.position_id = p.id AND f.side = 'buy' AND f.order_id IS NOT NULL ORDER BY f.created_at LIMIT 1)
JOIN ${charges("exchange_burn")} c ON c.idem_key = 'exchange:order:' || o.id || ':exchange_burn'
WHERE p.status = 'open';

INSERT OR IGNORE INTO exchange_close_held (charge, person_id, amount, book, code, order_id, position_id)
SELECT c.charge, c.person_id, c.stake + c.fee, 'real', o.code, o.id, NULL
FROM exchange_real_orders o
JOIN ${charges("exchange_burn")} c ON c.idem_key = 'exchange:order:' || o.id || ':exchange_burn'
WHERE o.side = 'buy' AND o.status IN ('open', 'charging')
  AND NOT EXISTS (SELECT 1 FROM exchange_postings x WHERE x.key = 'exchange:refund:' || o.id);

INSERT OR IGNORE INTO exchange_close_held (charge, person_id, amount, book, code, order_id, position_id)
SELECT c.charge, c.person_id, p.margin + ${feeLeft}, 'local', p.company, o.id, p.id
FROM exchange_positions p
JOIN exchange_orders o ON o.id = (SELECT f.order_id FROM exchange_fills f
  WHERE f.position_id = p.id AND f.side = 'buy' AND f.order_id IS NOT NULL ORDER BY f.created_at LIMIT 1)
JOIN ${charges("exchange_in")} c ON c.idem_key = 'exchange:order:' || o.id || ':exchange_in'
WHERE p.status = 'open';

INSERT OR IGNORE INTO exchange_close_held (charge, person_id, amount, book, code, order_id, position_id)
SELECT c.charge, c.person_id, c.stake + c.fee, 'local', o.company, o.id, NULL
FROM exchange_orders o
JOIN ${charges("exchange_in")} c ON c.idem_key = 'exchange:order:' || o.id || ':exchange_in'
WHERE o.side = 'buy' AND o.status IN ('open', 'charging')
  AND NOT EXISTS (SELECT 1 FROM exchange_postings x WHERE x.key = 'exchange:refund:' || o.id);

INSERT INTO economy_ledger (id, person_id, delta, reason, ref, idem_key, ts)
SELECT substr(h.charge, 1, 10) || CASE substr(h.charge, 11, 1) WHEN '0' THEN '1' ELSE '0' END || substr(h.charge, 12),
  h.person_id, h.amount, 'exchange_refund', h.charge, 'refund:' || h.charge, ${NOW}
FROM exchange_close_held h
WHERE h.amount > 0
  AND NOT EXISTS (SELECT 1 FROM economy_ledger r
    WHERE r.reason IN ('refund', 'refund_removed', 'exchange_refund') AND r.ref = h.charge)
  AND NOT EXISTS (SELECT 1 FROM economy_ledger r
    WHERE r.person_id = h.person_id AND r.idem_key = 'refund:' || h.charge)
ORDER BY h.person_id, h.charge;

INSERT INTO events (id, at, type, v, source, person_id, scope, tier, key, data)
SELECT substr(l.id, 1, 10) || CASE substr(l.id, 11, 1) WHEN '2' THEN '3' ELSE '2' END || substr(l.id, 12),
  l.ts, 'economy.posted', 1, 'economy',
  CASE l.person_id WHEN 'self' THEN NULL ELSE l.person_id END, 'owner', 'keep',
  'ledger:' || l.id,
  json_object('entry_id', l.id, 'person_id', l.person_id, 'delta', l.delta, 'reason', l.reason,
    'ref', l.ref, 'idem_key', l.idem_key, 'balance',
    (SELECT SUM(b.delta) FROM economy_ledger b WHERE b.person_id = l.person_id AND b.seq <= l.seq))
FROM economy_ledger l
WHERE (l.reason = 'exchange_refund'
    OR l.idem_key IN (SELECT json_extract(e.value, '$.key') FROM exchange_postings p, json_each(p.entries) e
      WHERE p.status = 'pending' AND p.covered = 0))
  AND NOT EXISTS (SELECT 1 FROM events x WHERE x.key = 'ledger:' || l.id)
ORDER BY l.seq;

UPDATE exchange_postings SET status = 'posted', posted_at = ${NOW}
WHERE status = 'pending' AND (covered = 0 OR EXISTS (SELECT 1 FROM economy_ledger x
  WHERE x.person_id = exchange_postings.person_id
    AND x.idem_key = json_extract(exchange_postings.entries, '$[0].key')));

INSERT INTO exchange_house_lines (day, kind, person_id, code, amount, ref, at)
SELECT ${DAY}, 'writeoff', p.person_id, '-',
  -(SELECT SUM(json_extract(e.value, '$.delta')) FROM json_each(p.entries) e), p.key, ${NOW}
FROM exchange_postings p
WHERE p.status = 'pending' AND p.key LIKE 'exchange:loss:%';

UPDATE exchange_postings SET status = 'short', posted_at = ${NOW} WHERE status = 'pending';

INSERT INTO exchange_house_lines (day, kind, person_id, code, amount, ref, at)
SELECT ${DAY}, 'refund', h.person_id, h.code, h.amount, h.order_id, ${NOW}
FROM exchange_close_held h
WHERE h.book = 'real' AND h.amount > 0
  AND EXISTS (SELECT 1 FROM economy_ledger r WHERE r.reason = 'exchange_refund' AND r.ref = h.charge);

UPDATE exchange_real_positions SET status = 'closed', closed_at = ${NOW}
WHERE status = 'open'
  AND id IN (SELECT position_id FROM exchange_close_held WHERE book = 'real' AND position_id IS NOT NULL);

UPDATE exchange_positions SET status = 'closed', closed_at = ${NOW}
WHERE status = 'open'
  AND id IN (SELECT position_id FROM exchange_close_held WHERE book = 'local' AND position_id IS NOT NULL);

UPDATE exchange_real_orders SET why = 'closed', ended_at = ${NOW},
  status = CASE WHEN status = 'charging' AND id NOT IN (SELECT order_id FROM exchange_close_held
    WHERE book = 'real' AND position_id IS NULL) THEN 'void' ELSE 'cancelled' END
WHERE status IN ('open', 'charging');

UPDATE exchange_orders SET why = 'closed', ended_at = ${NOW},
  status = CASE WHEN status = 'charging' AND id NOT IN (SELECT order_id FROM exchange_close_held
    WHERE book = 'local' AND position_id IS NULL) THEN 'void' ELSE 'cancelled' END
WHERE status IN ('open', 'charging');

DROP TABLE exchange_close_held;
`;

/** The market's state, the book, the vault, the news, the accounts, the notices, her words; the real side. */
export const exchangeSchema: PluginSchema = {
  plugin: "exchange",
  // Version 5 gives back through the economy's ledger.
  requires: ["economy"],
  migrations: [
    { version: 1, name: "init", sql: INIT },
    { version: 2, name: "real", sql: REAL },
    { version: 3, name: "names_and_closes", sql: NAMES_AND_CLOSES },
    { version: 4, name: "local_days", sql: LOCAL_DAYS },
    { version: 5, name: "close", sql: CLOSE },
  ],
};
