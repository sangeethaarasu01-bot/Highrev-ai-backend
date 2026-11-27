import mongoose, { type ConnectOptions } from "mongoose";
import type { Logger } from "pino";
import type { Env } from "../config/env.js";
import { buildMongoConnectionOptions } from "./connection-options.js";

export type DatabaseConnectionState =
  | "connected"
  | "disconnected"
  | "connecting"
  | "disconnecting";

export function mapReadyStateToStatus(
  readyState: number,
): DatabaseConnectionState {
  switch (readyState) {
    case 0:
      return "disconnected";
    case 1:
      return "connected";
    case 2:
      return "connecting";
    case 3:
      return "disconnecting";
    default:
      return "disconnected";
  }
}

export function getDatabaseStatus(): DatabaseConnectionState {
  return mapReadyStateToStatus(mongoose.connection.readyState);
}

let lifecycleHandlersAttached = false;

function attachLifecycleHandlers(logger: Logger): void {
  if (lifecycleHandlersAttached) {
    return;
  }
  lifecycleHandlersAttached = true;

  mongoose.connection.on("connected", () => {
    logger.info("MongoDB connection established");
  });

  mongoose.connection.on("disconnected", () => {
    logger.warn("MongoDB disconnected");
  });

  mongoose.connection.on("error", (error) => {
    logger.error({ err: error }, "MongoDB connection error");
  });

  mongoose.connection.on("reconnected", () => {
    logger.info("MongoDB reconnected");
  });
}

export async function connectDatabase(
  uri: string,
  logger: Logger,
  env?: Env,
): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    logger.info("MongoDB already connected");
    return;
  }

  attachLifecycleHandlers(logger);

  const options: ConnectOptions = env
    ? buildMongoConnectionOptions(env)
    : {
        autoIndex: false,
      };

  try {
    await mongoose.connect(uri, options);
    logger.info(
      {
        maxPoolSize: options.maxPoolSize,
        minPoolSize: options.minPoolSize,
        serverSelectionTimeoutMS: options.serverSelectionTimeoutMS,
        socketTimeoutMS: options.socketTimeoutMS,
      },
      "MongoDB connection configured",
    );
  } catch (error) {
    logger.error({ err: error }, "MongoDB initial connection failed");
    throw error;
  }
}

export async function disconnectDatabase(logger: Logger): Promise<void> {
  if (mongoose.connection.readyState === 0) {
    return;
  }
  await mongoose.disconnect();
  logger.info("MongoDB connection closed");
}