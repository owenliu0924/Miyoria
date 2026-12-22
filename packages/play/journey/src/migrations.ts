// The `journey` plugin's migrations, generated from the Drizzle tables in `schema.ts` with `pnpm --filter
// @miyoria/store schema:sql journey` (drizzle-kit, plus `STRICT`) and never edited after they are
// released: the runner refuses a database whose recorded checksum differs.

import type { PluginSchema } from "@miyoria/store";

const INIT = `CREATE TABLE \`journey_day\` (
	\`day\` text PRIMARY KEY,
	\`km\` real NOT NULL,
	\`diary\` text,
	\`written_at\` integer
) STRICT;

CREATE TABLE \`journey_find\` (
	\`id\` text PRIMARY KEY,
	\`at\` integer NOT NULL,
	\`day\` text NOT NULL,
	\`trip\` integer NOT NULL,
	\`said\` text,
	\`tries\` integer DEFAULT 0 NOT NULL
) STRICT;

CREATE TABLE \`journey_gift\` (
	\`id\` text PRIMARY KEY,
	\`trip\` integer NOT NULL,
	\`person_id\` text,
	\`thing\` text NOT NULL,
	\`given_at\` integer NOT NULL,
	\`home_at\` integer
) STRICT;

CREATE TABLE \`journey_post\` (
	\`id\` text PRIMARY KEY,
	\`day\` text NOT NULL,
	\`kind\` text NOT NULL,
	\`text\` text NOT NULL,
	\`state\` text NOT NULL,
	\`created_at\` integer NOT NULL,
	CONSTRAINT "journey_post_kind_check" CHECK("kind" IN ('find', 'night', 'forest')),
	CONSTRAINT "journey_post_state_check" CHECK("state" IN ('waiting', 'sent', 'dropped'))
) STRICT;

CREATE TABLE \`journey_state\` (
	\`id\` integer PRIMARY KEY,
	\`at\` integer NOT NULL,
	\`km\` real NOT NULL,
	\`trip\` integer NOT NULL,
	\`kind\` text,
	\`heading\` text,
	\`until_km\` real,
	\`busy\` text,
	\`rest_until\` integer,
	\`home_at\` integer,
	\`decided_day\` text,
	CONSTRAINT "journey_state_one_check" CHECK("id" = 1),
	CONSTRAINT "journey_state_km_check" CHECK("km" >= 0),
	CONSTRAINT "journey_state_kind_check" CHECK("kind" IN ('walk', 'north')),
	CONSTRAINT "journey_state_heading_check" CHECK("heading" IN ('north', 'home')),
	CONSTRAINT "journey_state_busy_check" CHECK("busy" IN ('talking', 'live'))
) STRICT;

CREATE UNIQUE INDEX \`journey_gift_person_idx\` ON \`journey_gift\` (\`trip\`,\`person_id\`);

CREATE UNIQUE INDEX \`journey_gift_thing_idx\` ON \`journey_gift\` (\`trip\`,\`thing\`);

CREATE INDEX \`journey_gift_home_idx\` ON \`journey_gift\` (\`home_at\`);

CREATE UNIQUE INDEX \`journey_post_day_idx\` ON \`journey_post\` (\`day\`,\`kind\`);

CREATE INDEX \`journey_post_state_idx\` ON \`journey_post\` (\`state\`,\`created_at\`);
`;

/** What people could give her for the road before; every one of them was an object. */
const OLD_THINGS: Readonly<Record<string, string>> = {
  umbrella: "折疊傘",
  spoon: "湯匙",
  "rubber-duck": "橡皮鴨",
  "heat-pack": "暖暖包",
  "bubble-wrap": "氣泡紙",
  plunger: "馬桶吸盤",
  fan: "小電風扇",
  sunscreen: "防曬乳",
  "swim-ring": "游泳圈",
  "alarm-clock": "鬧鐘",
  calculator: "計算機",
  socks: "襪子",
};
const OLD_NAME = `CASE g.\`thing\` ${Object.entries(OLD_THINGS)
  .map(([id, name]) => `WHEN '${id}' THEN '${name}'`)
  .join(" ")} ELSE g.\`thing\` END`;

/**
 * Version 2: what people give her is the economy's gifts, and the state only names what she has with
 * her. Whatever was given the old way becomes a gift she took, for nothing, under the same id; what
 * she carries now stays with her.
 */
const HOUSE = `ALTER TABLE \`journey_state\` ADD \`carrying\` text DEFAULT '[]' NOT NULL;

ALTER TABLE \`journey_state\` ADD \`packed_at\` integer;

UPDATE \`journey_state\`
SET \`packed_at\` = \`at\`,
  \`carrying\` = (SELECT json_group_array(g.\`id\`) FROM \`journey_gift\` g WHERE g.\`trip\` = \`journey_state\`.\`trip\`)
WHERE \`kind\` IS NOT NULL;

INSERT INTO \`gifts_requests\` (\`id\`, \`person_id\`, \`name\`, \`item\`, \`item_key\`, \`kind\`, \`price\`, \`priced_by\`,
  \`status\`, \`source\`, \`request_key\`, \`answered_by\`, \`created_at\`, \`expires_at\`, \`confirmed_at\`, \`answered_at\`)
SELECT g.\`id\`, g.\`person_id\`, COALESCE(p.\`name\`, ''), ${OLD_NAME}, ${OLD_NAME}, 'small_object', 0, 'rule',
  'accepted', 'web', 'journey:' || g.\`id\`, 'system', g.\`given_at\`, g.\`given_at\`, g.\`given_at\`, g.\`given_at\`
FROM \`journey_gift\` g LEFT JOIN \`persons\` p ON p.\`id\` = g.\`person_id\`;

DROP TABLE \`journey_gift\`;
`;

/** Where she walks: her place, what she has with her, what she found, her diary and her posts. */
export const journeySchema: PluginSchema = {
  plugin: "journey",
  requires: ["identity", "gifts"],
  migrations: [
    { version: 1, name: "init", sql: INIT },
    { version: 2, name: "house", sql: HOUSE },
  ],
};
