// The `quota` plugin's table outlived the quotas: "forget me" still clears a person's rows, the
// sandbox CPU ones included, and nobody else's.

import { openTestDb } from "@miyoria/store/testing";
import { expect, it } from "vitest";
import { quotaTables } from "../src/quota-store.js";

it("forgets one person's rows, by id and by account", () => {
  const t = openTestDb({ plugins: [quotaTables.schema] });
  for (const person of ["p1", "discord:1", "~cpu:p1", "~cpu:discord:1", "p2", "~cpu:p2"]) {
    t.db.run(
      `INSERT INTO quota_spend (person, slot, key, micros, updated_at)
       VALUES ($person, 'day', '2026-12-01', 5, 0)`,
      { person },
    );
  }
  const store = quotaTables.open({ db: t.db } as never);
  const account = { platform: "discord", id: "1" };
  expect(store.forgetPerson({ ids: ["p1"], accounts: [account] } as never)).toEqual({ spend: 4 });
  t.close();
});
