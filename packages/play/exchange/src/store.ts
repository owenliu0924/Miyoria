// What is left of the deep-sea exchange, removed 2026-12 (docs/archive/design/exchange.md is its design):
// the `exchange` plugin's tables on the store's database (`schema.ts`, `migrations.ts`), kept so an
// existing database still opens and migrates (version 5 gave members back what they still had in
// it), and so what people left in them is still on the data page, exported and moved by a merge.
// Nothing writes new rows. The rows are money records: a person asking to be forgotten keeps
// them, as the wallet keeps its rows.

import {
  type CategoryData,
  type Db,
  declined,
  type PersonHookResult,
  type PersonMerge,
  prefsPart,
  type StorePlugin,
  settingsPart,
  tablePart,
} from "@miyoria/store";
import type { PersonId, Timestamp } from "@miyoria/types";
import { eq, sql } from "drizzle-orm";
import { exchangeSchema } from "./migrations.js";
import {
  exchangeAccounts,
  exchangeFills,
  exchangeMarks,
  exchangeNotices,
  exchangeOrders,
  exchangePositions,
  exchangePostings,
  exchangeRealFills,
  exchangeRealOrders,
  exchangeRealPositions,
} from "./schema.js";

/** The exchange tables' person hook. */
export class ExchangeStore {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  #write<T>(fn: () => T): T {
    this.#db.ensureOpen();
    return this.#db.tx(fn);
  }

  account(person: PersonId) {
    this.#db.ensureOpen();
    return (
      this.#db.orm
        .select()
        .from(exchangeAccounts)
        .where(eq(exchangeAccounts.person_id, person))
        .get() ?? null
    );
  }

  /** Moves `absorb`'s rows to `keep`; their accounts become one (the older, any flag either set). */
  merge(keep: PersonId, absorb: PersonId): PersonHookResult {
    if (keep === absorb) return { counts: {} };
    return this.#write((): PersonHookResult => {
      const orm = this.#db.orm;
      const move = <
        T extends
          | typeof exchangeOrders
          | typeof exchangePositions
          | typeof exchangeFills
          | typeof exchangeNotices
          | typeof exchangePostings,
      >(
        table: T,
      ) =>
        Number(
          orm
            .update(table)
            .set({ person_id: keep } as never)
            .where(eq(table.person_id, absorb))
            .run().changes,
        );
      // A request key was a retry's of the absorbed person; the moved ones get one nobody will send.
      const orders = Number(
        orm
          .update(exchangeOrders)
          .set({ person_id: keep, request_key: sql`'merged:' || ${exchangeOrders.id}` })
          .where(eq(exchangeOrders.person_id, absorb))
          .run().changes,
      );
      const positions = move(exchangePositions);
      const fills = move(exchangeFills);
      const notices = move(exchangeNotices);
      const postings = move(exchangePostings);
      const mine = this.account(keep);
      const theirs = this.account(absorb);
      let accounts = 0;
      if (theirs) {
        const opened =
          mine && mine.opened_at < theirs.opened_at ? mine.opened_at : theirs.opened_at;
        const leverage =
          [mine?.leverage_at, theirs.leverage_at]
            .filter((x): x is Timestamp => x != null)
            .sort()[0] ?? null;
        orm
          .insert(exchangeAccounts)
          .values({
            person_id: keep,
            opened_at: opened,
            leverage_at: leverage,
            hide_boards: (mine?.hide_boards ?? false) || theirs.hide_boards,
            show_holdings: (mine?.show_holdings ?? false) && theirs.show_holdings,
            updated_at: theirs.opened_at,
          })
          .onConflictDoUpdate({
            target: exchangeAccounts.person_id,
            set: {
              opened_at: opened,
              leverage_at: leverage,
              hide_boards: (mine?.hide_boards ?? false) || theirs.hide_boards,
              show_holdings: (mine?.show_holdings ?? false) && theirs.show_holdings,
            },
          })
          .run();
        orm.delete(exchangeAccounts).where(eq(exchangeAccounts.person_id, absorb)).run();
        accounts = 1;
      }
      const real = this.#mergeReal(keep, absorb);
      return {
        counts: {
          ...real,
          exchange_orders: orders,
          exchange_positions: positions,
          exchange_fills: fills,
          exchange_notices: notices,
          exchange_postings: postings,
          exchange_accounts: accounts,
        },
      };
    });
  }

  #mergeReal(keep: PersonId, absorb: PersonId): Record<string, number> {
    const orm = this.#db.orm;
    const orders = Number(
      orm
        .update(exchangeRealOrders)
        .set({ person_id: keep, request_key: sql`'merged:' || ${exchangeRealOrders.id}` })
        .where(eq(exchangeRealOrders.person_id, absorb))
        .run().changes,
    );
    const positions = Number(
      orm
        .update(exchangeRealPositions)
        .set({ person_id: keep })
        .where(eq(exchangeRealPositions.person_id, absorb))
        .run().changes,
    );
    const fills = Number(
      orm
        .update(exchangeRealFills)
        .set({ person_id: keep })
        .where(eq(exchangeRealFills.person_id, absorb))
        .run().changes,
    );
    // Marks: the kept person's win where both have one.
    for (const m of orm
      .select()
      .from(exchangeMarks)
      .where(eq(exchangeMarks.person_id, absorb))
      .all())
      orm
        .insert(exchangeMarks)
        .values({ ...m, person_id: keep })
        .onConflictDoNothing()
        .run();
    const marks = Number(
      orm.delete(exchangeMarks).where(eq(exchangeMarks.person_id, absorb)).run().changes,
    );
    return {
      exchange_real_orders: orders,
      exchange_real_positions: positions,
      exchange_real_fills: fills,
      exchange_marks: marks,
    };
  }
}

// ---- the plugin -------------------------------------------------------------------------------

const cols = (names: Record<string, "text" | "num" | "ts" | "bool">) => names;

/** What people bought and sold is part of their coins, kept with the ledger. */
const exchangeData: readonly CategoryData[] = [
  {
    category: "relationships",
    parts: [
      // Each member's colours of up and down (`persons.prefs`; a settings store without people
      // keeps them as `exchange_colors:<platform>:<id>` keys).
      prefsPart("exchange_colors", "exchange_colors"),
      settingsPart("exchange_colors_keys", "global", [], ["exchange_colors:"]),
      tablePart(
        "exchange_accounts",
        "exchange_accounts",
        "node",
        "updated_at",
        "opened_at, person_id",
        cols({
          person_id: "text",
          opened_at: "ts",
          leverage_at: "ts",
          hide_boards: "bool",
          show_holdings: "bool",
          updated_at: "ts",
        }),
      ),
      tablePart(
        "exchange_orders",
        "exchange_orders",
        "node",
        "created_at",
        "created_at, id",
        cols({
          id: "text",
          person_id: "text",
          platform: "text",
          account_id: "text",
          name: "text",
          request_key: "text",
          company: "text",
          side: "text",
          kind: "text",
          limit_price: "num",
          coins: "num",
          margin: "num",
          exposure: "num",
          fee: "num",
          leverage: "num",
          qty: "num",
          position_id: "text",
          placed_round: "num",
          expires_day: "num",
          status: "text",
          why: "text",
          fill_id: "text",
          created_at: "ts",
          ended_at: "ts",
        }),
      ),
      tablePart(
        "exchange_positions",
        "exchange_positions",
        "node",
        "created_at",
        "created_at, id",
        cols({
          id: "text",
          person_id: "text",
          company: "text",
          leverage: "num",
          qty: "num",
          cost: "num",
          margin: "num",
          loan: "num",
          carry: "num",
          day: "num",
          round: "num",
          warned_half: "num",
          warned_near: "num",
          status: "text",
          closed_round: "num",
          created_at: "ts",
          closed_at: "ts",
        }),
      ),
      tablePart(
        "exchange_fills",
        "exchange_fills",
        "node",
        "created_at",
        "created_at, id",
        cols({
          id: "text",
          order_id: "text",
          person_id: "text",
          company: "text",
          side: "text",
          kind: "text",
          position_id: "text",
          leverage: "num",
          qty: "num",
          price: "num",
          gross: "num",
          fee: "num",
          tax: "num",
          carry: "num",
          paid: "num",
          vault: "num",
          round: "num",
          by: "text",
          created_at: "ts",
        }),
      ),
      tablePart(
        "exchange_postings",
        "exchange_postings",
        "node",
        "created_at",
        "created_at, key",
        cols({
          key: "text",
          person_id: "text",
          entries: "text",
          ref: "text",
          covered: "bool",
          status: "text",
          created_at: "ts",
          posted_at: "ts",
        }),
      ),
      tablePart(
        "exchange_notices",
        "exchange_notices",
        "node",
        "created_at",
        "created_at, id",
        cols({
          id: "text",
          person_id: "text",
          kind: "text",
          position_id: "text",
          order_id: "text",
          round: "num",
          text: "text",
          created_at: "ts",
          sent_at: "ts",
        }),
      ),
      tablePart(
        "exchange_rounds",
        "exchange_rounds",
        "node",
        "settled_at",
        "round",
        cols({
          round: "num",
          day: "num",
          due_at: "ts",
          status: "text",
          fish: "num",
          level: "num",
          vault: "num",
          obligations: "num",
          burned: "num",
          volume: "num",
          breaker: "bool",
          prices: "text",
          settled_at: "ts",
        }),
      ),
      tablePart(
        "exchange_news",
        "exchange_news",
        "node",
        "created_at",
        "round, id",
        cols({
          id: "text",
          round: "num",
          day: "num",
          company: "text",
          kind: "text",
          direction: "text",
          size: "text",
          move: "num",
          headline: "text",
          body: "text",
          worded_by: "text",
          created_at: "ts",
          worded_at: "ts",
        }),
      ),
      tablePart(
        "exchange_vault",
        "exchange_vault",
        "node",
        "at",
        "id",
        cols({
          id: "num",
          round: "num",
          kind: "text",
          amount: "num",
          balance: "num",
          ref: "text",
          at: "ts",
        }),
      ),
      tablePart(
        "exchange_words",
        "exchange_words",
        "node",
        "created_at",
        "created_at, key",
        cols({
          key: "text",
          kind: "text",
          day: "num",
          text: "text",
          by: "text",
          data: "text",
          created_at: "ts",
          posted_at: "ts",
        }),
      ),
      tablePart(
        "exchange_state",
        "exchange_state",
        "node",
        "updated_at",
        "id",
        cols({
          id: "num",
          seed: "text",
          market: "text",
          vault: "num",
          burned: "num",
          held_day: "num",
          owed: "text",
          paused: "bool",
          paused_by: "text",
          created_at: "ts",
          updated_at: "ts",
        }),
      ),
    ],
  },
];

/** The `exchange` plugin's tables and code (`StorePlugin`). */
export const exchangeTables: StorePlugin<ExchangeStore> = {
  schema: exchangeSchema,
  open: ({ db }) => new ExchangeStore(db),
  data: exchangeData,
  // Money is kept (v5-data §2.5), like the ledger the coins are in.
  forgetPerson: () => declined("orders, holdings and fills are money records and are kept"),
  mergePerson: (opened, { keep, absorb }: PersonMerge) => opened.merge(keep, absorb),
};
