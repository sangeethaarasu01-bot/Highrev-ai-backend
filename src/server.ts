import dotenv from "dotenv";
import type { Server } from "node:http";
import { parseEnv } from "./config/env.js";
import { connectDatabase, disconnectDatabase } from "./database/mongoose.js";
import { ensureRegisteredIndexes } from "./database/indexes/index-sync.js";
import { runPendingMigrations } from "./database/migrations/migration-runner.js";
import { createApp } from "./app.js";
import { createLogger } from "./utils/logger.js";

dotenv.config();

const env = parseEnv();
const logger = createLogger(env.LOG_LEVEL);

const app = createApp({ env, logger });

let httpServer: Server | undefined;

async function start(): Promise<void> {
  try {
    await connectDatabase(env.MONGODB_URI, logger, env);
    await runPendingMigrations(logger);
    if (env.DATABASE_AUTO_INDEX) {
      await ensureRegisteredIndexes(logger);
    }
  } catch {
    logger.warn(
      "Server starting without active MongoDB connection; health check will report unhealthy until connected",
    );
  }

  httpServer = app.listen(env.PORT, () => {
    logger.info(
      { port: env.PORT, nodeEnv: env.NODE_ENV },
      "HighRev backend listening",
    );
  });
}

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, "Graceful shutdown started");

  if (httpServer) {
    await new Promise<void>((resolve, reject) => {
      httpServer?.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
    logger.info("HTTP server closed");
  }

  await disconnectDatabase(logger);
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

start().catch((error) => {
  logger.fatal({ err: error }, "Failed to start server");
  process.exit(1);
});