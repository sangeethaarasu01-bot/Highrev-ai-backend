import type { MigrationDefinition } from "./migration.types.js";

const foundationMigration: MigrationDefinition = {
  migrationId: "001-database-foundation",
  version: 1,
  description: "Initialize migration tracking infrastructure",
  up: async () => {
    // No-op: records only. Does not modify users, sessions, or workspaces.
  },
};

export const MIGRATIONS: MigrationDefinition[] = [foundationMigration].sort(
  (left, right) => left.version - right.version,
);