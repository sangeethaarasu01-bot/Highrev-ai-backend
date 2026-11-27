import type { ConnectOptions } from "mongoose";
import type { Env } from "../config/env.js";

export function buildMongoConnectionOptions(env: Env): ConnectOptions {
  return {
    maxPoolSize: env.MONGODB_MAX_POOL_SIZE,
    minPoolSize: env.MONGODB_MIN_POOL_SIZE,
    serverSelectionTimeoutMS: env.MONGODB_SERVER_SELECTION_TIMEOUT_MS,
    socketTimeoutMS: env.MONGODB_SOCKET_TIMEOUT_MS,
    autoIndex: false,
  };
}