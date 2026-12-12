// The economy's ledger as its version 1 makes it, for tests of the `exchange` plugin's tables: the
// plugin's version 5 gives back through it (`requires: ["economy"]`), and this package does not
// depend on the economy.

import type { PluginSchema, StorePlugin } from "@miyoria/store";

export const economyLedgerSchema: PluginSchema = {
  plugin: "economy",
  migrations: [
    {
      version: 1,
      name: "init",
      sql: `CREATE TABLE \`economy_ledger\` (
	\`seq\` integer PRIMARY KEY AUTOINCREMENT,
	\`id\` text NOT NULL,
	\`person_id\` text NOT NULL,
	\`delta\` integer NOT NULL,
	\`reason\` text NOT NULL,
	\`ref\` text,
	\`idem_key\` text,
	\`ts\` integer NOT NULL
) STRICT;
CREATE UNIQUE INDEX \`economy_ledger_id_idx\` ON \`economy_ledger\` (\`id\`);
CREATE UNIQUE INDEX \`economy_ledger_idem_idx\` ON \`economy_ledger\` (\`person_id\`,\`idem_key\`);
CREATE INDEX \`economy_ledger_reason_idx\` ON \`economy_ledger\` (\`reason\`,\`ts\`);
`,
    },
  ],
};

/** The same, as a store plugin with no code. */
export const economyLedgerTables: StorePlugin<null> = {
  schema: economyLedgerSchema,
  open: () => null,
};
