import { AppError } from "../../middleware/error-handler.js";
import { redactSecrets } from "../../config/ai-secrets.js";

export type AiProviderHttpOptions = {
  url: string;
  headers: Record<string, string>;
  body: unknown;
  timeoutMs: number;
  maxRetries: number;
  retryBaseMs: number;
  apiKey: string;
};

const MAX_RETRY_DELAY_MS = 8_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryDelayMs(
  attempt: number,
  retryBaseMs: number,
  retryAfterHeader: string | null,
): number {
  if (retryAfterHeader) {
    const seconds = Number(retryAfterHeader);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(seconds * 1000, MAX_RETRY_DELAY_MS);
    }
  }
  return Math.min(retryBaseMs * 2 ** attempt, MAX_RETRY_DELAY_MS);
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function mapProviderHttpError(status: number): AppError {
  if (status === 401 || status === 403) {
    return new AppError("AI provider authentication failed", 401);
  }
  if (status === 429) {
    return new AppError("AI provider rate limit exceeded", 429);
  }
  if (status === 408) {
    return new AppError("AI provider request timed out", 504);
  }
  if (status >= 500) {
    return new AppError("AI provider request failed", 502);
  }
  return new AppError("AI provider request failed", 502);
}

function isTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  if (error.name === "TimeoutError" || error.name === "AbortError" || error.name === "DOMException") {
    return true;
  }
  const message = error.message.toLowerCase();
  return (
    message.includes("abort") ||
    message.includes("timeout") ||
    message.includes("timed out") ||
    message.includes("terminated")
  );
}

export async function postAiJson(
  input: AiProviderHttpOptions,
): Promise<unknown> {
  const maxAttempts = Math.max(1, input.maxRetries + 1);
  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), input.timeoutMs);

    try {
      const response = await fetch(input.url, {
        method: "POST",
        headers: input.headers,
        body: JSON.stringify(input.body),
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => ({}))) as unknown;

      if (response.ok) {
        return payload;
      }

      if (isRetryableStatus(response.status) && attempt < maxAttempts - 1) {
        const retryAfter =
          typeof response.headers?.get === "function"
            ? response.headers.get("retry-after")
            : null;
        await sleep(retryDelayMs(attempt, input.retryBaseMs, retryAfter));
        continue;
      }

      throw mapProviderHttpError(response.status);
    } catch (error) {
      lastError = error;
      if (error instanceof AppError) {
        throw error;
      }
      if (isTimeoutError(error)) {
        throw new AppError("AI provider request timed out", 504);
      }
      if (attempt < maxAttempts - 1) {
        await sleep(retryDelayMs(attempt, input.retryBaseMs, null));
        continue;
      }
      const message = redactSecrets(
        error instanceof Error ? error.message : "AI provider is unreachable",
        [input.apiKey],
      );
      throw new AppError(
        message.includes("timed out")
          ? "AI provider request timed out"
          : "AI provider is unreachable",
        502,
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  if (lastError instanceof AppError) {
    throw lastError;
  }
  throw new AppError("AI provider is unreachable", 502);
}
