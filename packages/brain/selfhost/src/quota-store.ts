// The `quota` plugin of the store. The per-person quotas are gone and nothing writes its table any
// more; it stays, so a database that has it still opens and migrates, and "forget me" still deletes
// a person's old rows in it.

import type { Db, PersonForget, StorePlugin } from "@miyoria/store";
import { accountRefString } from "@miyoria/types";
import { inArray } from "drizzle-orm";
import { quotaSchema } from "./quota-migrations.js";
import { quotaSpend as Q } from "./quota-schema.js";

/** What marks a sandbox-CPU row in `person`: `~` never starts a person id or an account. */
const WORK_KEY_PREFIX = "~cpu:";

export class QuotaStore {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  /** "Forget me": the person's rows, by id and by account, are deleted. */
  forgetPerson(request: PersonForget): { spend: number } {
    const who = [...request.ids, ...request.accounts.map((a) => accountRefString(a))];
    if (who.length === 0) return { spend: 0 };
    // The person's sandbox CPU rows go with their AI rows.
    const keys = [...who, ...who.map((k) => WORK_KEY_PREFIX + k)];
    const out = this.#db.orm.delete(Q).where(inArray(Q.person, keys)).run();
    return { spend: Number(out.changes ?? 0) };
  }
}

export const quotaTables: StorePlugin<QuotaStore> = {
  schema: quotaSchema,
  open: ({ db }) => new QuotaStore(db),
  forgetPerson: (store, request: PersonForget) => ({ counts: store.forgetPerson(request) }),
};
