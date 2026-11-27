import mongoose, { type ClientSession } from "mongoose";
import type { Logger } from "pino";
import { AppError } from "../middleware/error-handler.js";

const TRANSIENT_ERROR_LABELS = new Set([
  "TransientTransactionError",
  "UnknownTransactionCommitResult",
]);

export type TransactionRunnerOptions = {
  logger?: Logger;
  maxRetries?: number;
};

function isTransientTransactionError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const labels = (error as { errorLabels?: string[] }).errorLabels;
  if (!Array.isArray(labels)) {
    return false;
  }

  return labels.some((label) => TRANSIENT_ERROR_LABELS.has(label));
}

export async function assertTransactionsSupported(): Promise<void> {
  if (mongoose.connection.readyState !== 1) {
    throw new AppError("Database is not connected", 503);
  }

  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    await session.abortTransaction();
  } catch {
    throw new AppError(
      "MongoDB transactions require a replica set. Configure a replica set for transactional operations.",
      503,
    );
  } finally {
    await session.endSession();
  }
}

export async function runInTransaction<T>(
  operation: (session: ClientSession) => Promise<T>,
  options?: TransactionRunnerOptions,
): Promise<T> {
  const maxRetries = options?.maxRetries ?? 2;
  await assertTransactionsSupported();

  let attempt = 0;
  let lastError: unknown;

  while (attempt <= maxRetries) {
    const session = await mongoose.startSession();
    try {
      session.startTransaction();
      const result = await operation(session);
      await session.commitTransaction();
      return result;
    } catch (error) {
      lastError = error;
      await session.abortTransaction();

      if (isTransientTransactionError(error) && attempt < maxRetries) {
        options?.logger?.warn(
          { attempt: attempt + 1, err: error },
          "Transient transaction error; retrying",
        );
        attempt += 1;
        continue;
      }

      throw error;
    } finally {
      await session.endSession();
    }
  }

  throw lastError;
}