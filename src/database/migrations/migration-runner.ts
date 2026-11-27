import type { Logger } from "pino";
import { MigrationRecord } from "./migration-record.model.js";
import { MIGRATIONS } from "./registry.js";

export type MigrationRunSummary = {
  applied: string[];
  skipped: string[];
  failed: string[];
};

export async function runPendingMigrations(
  logger: Logger,
): Promise<MigrationRunSummary> {
  const summary: MigrationRunSummary = {
    applied: [],
    skipped: [],
    failed: [],
  };

  for (const migration of MIGRATIONS) {
    const existing = await MigrationRecord.findOne({
      migrationId: migration.migrationId,
      status: "applied",
    });

    if (existing) {
      summary.skipped.push(migration.migrationId);
      continue;
    }

    try {
      await migration.up();

      await MigrationRecord.findOneAndUpdate(
        { migrationId: migration.migrationId },
        {
          migrationId: migration.migrationId,
          version: migration.version,
          status: "applied",
          appliedAt: new Date(),
          $unset: { failedAt: "", errorMessage: "" },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );

      summary.applied.push(migration.migrationId);
      logger.info(
        { migrationId: migration.migrationId, version: migration.version },
        "Migration applied",
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown migration error";

      await MigrationRecord.findOneAndUpdate(
        { migrationId: migration.migrationId },
        {
          migrationId: migration.migrationId,
          version: migration.version,
          status: "failed",
          failedAt: new Date(),
          errorMessage: message,
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );

      summary.failed.push(migration.migrationId);
      logger.error(
        { migrationId: migration.migrationId, err: error },
        "Migration failed",
      );
      throw error;
    }
  }

  return summary;
}