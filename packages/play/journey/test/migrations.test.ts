// Version 2 of the journey's tables on a database that has gifts of the old kind: nothing given is
// lost, and what she carries stays with her.

import { identitySchema, migrate } from "@miyoria/store";
import { openTestDb } from "@miyoria/store/testing";
import { expect, it } from "vitest";
import { giftSchema } from "../../../economy/src/gift-migrations.js";
import { GiftTables } from "../../../economy/src/gift-tables.js";
import { JourneyStore, journeySchema } from "../src/index.js";

it("turns what people gave her for the road into gifts she took", () => {
  const first = { ...journeySchema, migrations: journeySchema.migrations.slice(0, 1) };
  const t = openTestDb({ identity: true, plugins: [giftSchema, first] });
  try {
    const at = Date.UTC(2026, 11, 22) * 1000;
    t.db.exec(`
      INSERT INTO persons (id, name, handle, created_at) VALUES ('p1', '阿明', 'ming', ${at});
      INSERT INTO journey_state (id, at, km, trip, kind, heading) VALUES (1, ${at + 5}, 7, 2, 'north', 'north');
      INSERT INTO journey_gift (id, trip, person_id, thing, given_at, home_at) VALUES
        ('g1', 1, 'p1', 'umbrella', ${at}, ${at + 1}),
        ('g2', 2, 'p1', 'rubber-duck', ${at + 2}, NULL),
        ('g3', 2, NULL, 'plunger', ${at + 3}, NULL);`);
    migrate(t.db, [identitySchema, giftSchema, journeySchema]);
    const house = new GiftTables(t.db).objects(10);
    expect(house.map((g) => [g.id, g.item, g.person, g.name, g.price])).toEqual([
      ["g3", "馬桶吸盤", null, "", 0],
      ["g2", "橡皮鴨", "p1", "阿明", 0],
      ["g1", "折疊傘", "p1", "阿明", 0],
    ]);
    const state = new JourneyStore(t.db).walk();
    expect(state).toMatchObject({ walk: { km: 7, trip: 2 } });
    expect(state?.carrying.sort()).toEqual(["g2", "g3"]);
    expect(state?.packed_at).not.toBeNull();
  } finally {
    t.close();
  }
});
