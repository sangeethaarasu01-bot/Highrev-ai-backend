import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { parseEnv } from "../src/config/env.js";
import { createLogger } from "../src/utils/logger.js";
import {
  connectDatabase,
  disconnectDatabase,
} from "../src/database/mongoose.js";

const logger = createLogger("silent");

let replSet: MongoMemoryReplSet | undefined;
let usingExternalUri = false;

async function connectWithUri(uri: string): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  process.env.MONGODB_URI = uri;
  const env = parseEnv(process.env);
  await connectDatabase(uri, logger, env);
}

/**
 * Prefer `TEST_MONGODB_URI` when set (local/Docker replica set) to avoid downloading
 * mongodb-memory-server binaries on every machine.
 */
async function tryConnectExternalTestDatabase(): Promise<boolean> {
  const externalUri = process.env.TEST_MONGODB_URI?.trim();
  if (!externalUri) {
    return false;
  }

  await connectWithUri(externalUri);
  usingExternalUri = true;
  return true;
}

export async function startMemoryDatabase(): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    if (replSet || usingExternalUri) {
      return;
    }
  }

  if (await tryConnectExternalTestDatabase()) {
    return;
  }

  if (replSet) {
    await replSet.stop({ force: true });
    replSet = undefined;
  }

  usingExternalUri = false;

  replSet = await MongoMemoryReplSet.create({
    replSet: {
      count: 1,
      storageEngine: "wiredTiger",
    },
    instance: {
      launchTimeout: 180_000,
    },
    binary: process.env.MONGOMS_SYSTEM_BINARY
      ? undefined
      : {
          version: process.env.MONGOMS_VERSION ?? "7.0.14",
        },
  });

  await connectWithUri(replSet.getUri());
}

export async function stopMemoryDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await disconnectDatabase(logger);
  }

  if (replSet) {
    await replSet.stop();
    replSet = undefined;
  }

  usingExternalUri = false;
}

export async function clearDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 1) {
    return;
  }

  const collections = mongoose.connection.collections;
  await Promise.all(
    Object.values(collections).map(async (collection) => {
      await collection.deleteMany({});
    }),
  );
}