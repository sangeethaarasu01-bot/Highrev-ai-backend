export type ExtractionFailureReasonSummary = {
  code: string;
  count: number;
  sample?: string;
};

export type ExtractionCoverage = {
  discovered: number;
  processed: number;
  persisted: number;
  unavailable: number;
  failedApi: number;
  failedPersist: number;
  failureReasons: ExtractionFailureReasonSummary[];
};

export function createEmptyExtractionCoverage(): ExtractionCoverage {
  return {
    discovered: 0,
    processed: 0,
    persisted: 0,
    unavailable: 0,
    failedApi: 0,
    failedPersist: 0,
    failureReasons: [],
  };
}

export function recordFailureReason(
  coverage: ExtractionCoverage,
  code: string,
  message?: string,
): void {
  const existing = coverage.failureReasons.find((item) => item.code === code);
  if (existing) {
    existing.count += 1;
    if (!existing.sample && message) {
      existing.sample = message.slice(0, 500);
    }
    return;
  }
  coverage.failureReasons.push({
    code,
    count: 1,
    sample: message?.slice(0, 500),
  });
}

export function mergeExtractionCoverage(
  target: ExtractionCoverage,
  delta: Partial<ExtractionCoverage>,
): void {
  target.discovered += delta.discovered ?? 0;
  target.processed += delta.processed ?? 0;
  target.persisted += delta.persisted ?? 0;
  target.unavailable += delta.unavailable ?? 0;
  target.failedApi += delta.failedApi ?? 0;
  target.failedPersist += delta.failedPersist ?? 0;
  if (delta.failureReasons) {
    for (const reason of delta.failureReasons) {
      const existing = target.failureReasons.find((item) => item.code === reason.code);
      if (existing) {
        existing.count += reason.count;
      } else {
        target.failureReasons.push({ ...reason });
      }
    }
  }
}