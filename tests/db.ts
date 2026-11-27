import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import { parseEnv } from "../src/config/env.js";
import { connectDatabase, disconnectDatabase } from "../src/database/mongoose.js";
import { createLogger } from "../src/utils/logger.js";

let mongoServer: MongoMemoryReplSet | undefined;
const silentLogger = createLogger("silent");

export async function startMemoryDatabase(): Promise<string> {
  mongoServer = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  const uri = mongoServer.getUri();
  process.env.MONGODB_URI = uri;
  await connectDatabase(uri, silentLogger, parseEnv(process.env));
  return uri;
}

export async function stopMemoryDatabase(): Promise<void> {
  await disconnectDatabase(silentLogger);
  if (mongoServer) {
    await mongoServer.stop();
    mongoServer = undefined;
  }
}

export async function clearDatabase(): Promise<void> {
  if (mongoose.connection.readyState === 0) {
    return;
  }
  const collections = mongoose.connection.collections;
  await Promise.all(
    Object.values(collections).map((collection) => collection.deleteMany({})),
  );
}