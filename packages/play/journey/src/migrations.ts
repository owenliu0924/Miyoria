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

/** Where she walks: her place, what she found, her diary, her posts and what people gave her. */
export const journeySchema: PluginSchema = {
  plugin: "journey",
  requires: ["identity"],
  migrations: [{ version: 1, name: "init", sql: INIT }],
};
