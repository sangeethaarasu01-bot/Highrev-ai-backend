export type MigrationContext = {
  migrationId: string;
  version: number;
};

export type MigrationDefinition = {
  migrationId: string;
  version: number;
  description: string;
  up: () => Promise<void>;
};