import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { parseEnv } from "../src/config/env.js";
import { buildMongoConnectionOptions } from "../src/database/connection-options.js";
import { buildAuditRecord } from "../src/database/audit/build-audit-record.js";
import { inspectModelIndexes, ensureRegisteredIndexes } from "../src/database/indexes/index-sync.js";
import { runPendingMigrations } from "../src/database/migrations/migration-runner.js";
import { MigrationRecord } from "../src/database/migrations/migration-record.model.js";
import {
  connectDatabase,
  disconnectDatabase,
  getDatabaseStatus,
} from "../src/database/mongoose.js";
import { assertActiveWorkspaceMembership } from "../src/database/tenant/tenant-access.js";
import { buildWorkspaceScopedFilter } from "../src/database/tenant/tenant-queries.js";
import { runInTransaction, assertTransactionsSupported } from "../src/database/transactions.js";
import { User } from "../src/modules/users/user.model.js";
import { Workspace } from "../src/modules/workspaces/workspace.model.js";
import { WorkspaceMembership } from "../src/modules/memberships/membership.model.js";
import { AppError } from "../src/middleware/error-handler.js";
import { createLogger } from "../src/utils/logger.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";

const logger = createLogger("silent");

describe("database foundation", () => {
  beforeAll(async () => {
    await startMemoryDatabase();
  });

  afterAll(async () => {
    await stopMemoryDatabase();
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  afterEach(async () => {
    if (mongoose.connection.readyState === 0) {
      await connectDatabase(process.env.MONGODB_URI!, logger, parseEnv(process.env));
    }
  });

  it("connects with environment-based pool and timeout options", async () => {
    expect(getDatabaseStatus()).toBe("connected");
    const env = parseEnv(process.env);
    expect(env.MONGODB_MAX_POOL_SIZE).toBe(20);
    expect(env.MONGODB_SERVER_SELECTION_TIMEOUT_MS).toBe(10_000);
  });

  it("fails fast on invalid connection URIs", async () => {
    const isolated = mongoose.createConnection();
    const env = parseEnv(process.env);
    await expect(
      isolated.openUri("mongodb://127.0.0.1:1/invalid", {
        ...buildMongoConnectionOptions(env),
        serverSelectionTimeoutMS: 500,
      }),
    ).rejects.toThrow();
    await isolated.close();
  });

  it("shuts down gracefully", async () => {
    await disconnectDatabase(logger);
    expect(getDatabaseStatus()).toBe("disconnected");
    await connectDatabase(process.env.MONGODB_URI!, logger, parseEnv(process.env));
    expect(getDatabaseStatus()).toBe("connected");
  });

  it("supports replica-set transactions", async () => {
    await expect(assertTransactionsSupported()).resolves.toBeUndefined();
  });

  it("commits transactional writes on success", async () => {
    const created = await runInTransaction(async (session) => {
      const [user] = await User.create(
        [
          {
            fullName: "Txn User",
            email: "txn@highrev.test",
            passwordHash: "hashed",
          },
        ],
        { session },
      );
      return user?._id.toString();
    });

    const found = await User.findById(created);
    expect(found?.email).toBe("txn@highrev.test");
  });

  it("retries transient transaction errors", async () => {
    let attempts = 0;

    const result = await runInTransaction(
      async () => {
        attempts += 1;
        if (attempts < 2) {
          const err = new Error("transient") as Error & {
            errorLabels: string[];
          };
          err.errorLabels = ["TransientTransactionError"];
          throw err;
        }
        return "committed";
      },
      { logger, maxRetries: 2 },
    );

    expect(result).toBe("committed");
    expect(attempts).toBe(2);
  });

  it("rolls back transactional writes on failure", async () => {
    await expect(
      runInTransaction(async (session) => {
        await User.create(
          [
            {
              fullName: "Rollback User",
              email: "rollback@highrev.test",
              passwordHash: "hashed",
            },
          ],
          { session },
        );
        throw new Error("force rollback");
      }),
    ).rejects.toThrow("force rollback");

    const found = await User.findOne({ email: "rollback@highrev.test" });
    expect(found).toBeNull();
  });

  it("denies cross-workspace membership access", async () => {
    const owner = await User.create({
      fullName: "Owner",
      email: "owner-tenant@highrev.test",
      passwordHash: "hashed",
    });
    const outsider = await User.create({
      fullName: "Outsider",
      email: "outsider-tenant@highrev.test",
      passwordHash: "hashed",
    });
    const workspace = await Workspace.create({
      name: "Tenant A",
      slug: "tenant-a",
      ownerId: owner._id,
      status: "active",
    });
    await WorkspaceMembership.create({
      workspaceId: workspace._id,
      userId: owner._id,
      role: "owner",
      status: "active",
      joinedAt: new Date(),
    });

    await expect(
      assertActiveWorkspaceMembership(outsider._id.toString(), workspace._id.toString()),
    ).rejects.toBeInstanceOf(AppError);
  });

  it("builds workspace-scoped query filters", () => {
    const workspaceId = new mongoose.Types.ObjectId().toString();
    const filter = buildWorkspaceScopedFilter<{ name: string }>(workspaceId, {
      name: "Example",
    });

    expect(filter.workspaceId).toBe(workspaceId);
    expect(filter.name).toBe("Example");
  });

  it(
    "ensures registered indexes without dropping unexpected indexes",
    async () => {
      await ensureRegisteredIndexes(logger);
      const inspection = await inspectModelIndexes(User);
      expect(inspection.existing.length).toBeGreaterThan(0);
      expect(inspection.expected.some((index) => index.key.email === 1)).toBe(true);
    },
    15_000,
  );

  it("runs migrations idempotently", async () => {
    const first = await runPendingMigrations(logger);
    expect(first.applied).toContain("001-database-foundation");

    const second = await runPendingMigrations(logger);
    expect(second.skipped).toContain("001-database-foundation");
    expect(
      await MigrationRecord.countDocuments({
        migrationId: "001-database-foundation",
        status: "applied",
      }),
    ).toBe(1);
  });

  it("records migration failures", async () => {
    const registry = (await import("../src/database/migrations/registry.js"))
      .MIGRATIONS;

    const failingModule = {
      migrationId: "999-test-failure",
      version: 999,
      description: "Injected failing migration",
      up: async () => {
        throw new Error("forced migration failure");
      },
    };

    registry.push(failingModule);

    try {
      await expect(runPendingMigrations(logger)).rejects.toThrow(
        "forced migration failure",
      );

      const record = await MigrationRecord.findOne({
        migrationId: "999-test-failure",
      });
      expect(record?.status).toBe("failed");
      expect(record?.errorMessage).toContain("forced migration failure");
    } finally {
      registry.pop();
    }
  });

  it("redacts sensitive audit metadata", () => {
    const record = buildAuditRecord({
      actorId: "user-1",
      workspaceId: "workspace-1",
      action: "login",
      resourceType: "session",
      resourceId: "session-1",
      metadata: {
        password: "secret",
        accessToken: "token",
        note: "safe",
      },
    });

    expect(record.metadata.password).toBe("[Redacted]");
    expect(record.metadata.accessToken).toBe("[Redacted]");
    expect(record.metadata.note).toBe("safe");
    expect(record.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});