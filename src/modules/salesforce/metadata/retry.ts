import { AppError } from "../../../middleware/error-handler.js";

export type RetryOptions = {
  maxAttempts: number;
  initialDelayMs: number;
  shouldRetry?: (error: unknown, statusCode?: number) => boolean;
};

const DEFAULT_RETRY_OPTIONS: RetryOptions = {
  maxAttempts: 4,
  initialDelayMs: 250,
  shouldRetry: (_error, statusCode) => {
    if (statusCode === 401 || statusCode === 403) {
      return false;
    }
    if (statusCode === 429) {
      return true;
    }
    return statusCode === undefined || (statusCode >= 500 && statusCode < 600);
  },
};

export async function withExponentialBackoff<T>(
  action: () => Promise<T>,
  options?: Partial<RetryOptions>,
): Promise<T> {
  const config = { ...DEFAULT_RETRY_OPTIONS, ...options };
  let attempt = 0;
  let lastError: unknown;

  while (attempt < config.maxAttempts) {
    try {
      return await action();
    } catch (error) {
      lastError = error;
      const statusCode =
        error instanceof AppError
          ? error.statusCode
          : (error as { statusCode?: number }).statusCode;
      const retryable = config.shouldRetry?.(error, statusCode) ?? false;
      attempt += 1;
      if (!retryable || attempt >= config.maxAttempts) {
        throw error;
      }
      const delay = config.initialDelayMs * 2 ** (attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw lastError;
}

export async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let index = 0;

  async function runWorker(): Promise<void> {
    while (index < items.length) {
      const current = index;
      index += 1;
      results[current] = await worker(items[current]!, current);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => runWorker(),
  );
  await Promise.all(workers);
  return results;
}