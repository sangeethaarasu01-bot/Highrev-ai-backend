import type { ExtractionCoverage } from "./extraction-coverage.types.js";

export type ExtractionOutcomeStatus =
  | "completed"
  | "failed_partial"
  | "failed";

export function resolveFlowExtractionStatus(input: {
  coverage: ExtractionCoverage;
  persistedDefinitionCount: number;
  versionApiFailures: number;
  versionPersistFailures: number;
}): ExtractionOutcomeStatus {
  const { coverage, persistedDefinitionCount } = input;
  if (persistedDefinitionCount === 0 && coverage.discovered === 0) {
    return "failed";
  }
  if (persistedDefinitionCount === 0) {
    return "failed";
  }
  const missingHeaders = coverage.persisted < coverage.discovered;
  const hasHardFailures =
    coverage.failedApi > 0 ||
    coverage.failedPersist > 0 ||
    input.versionApiFailures > 0 ||
    input.versionPersistFailures > 0 ||
    missingHeaders;
  return hasHardFailures ? "failed_partial" : "completed";
}

export function resolveSecurityExtractionStatus(input: {
  profileCount: number;
  permissionSetCount: number;
  failedComponentCount: number;
}): ExtractionOutcomeStatus {
  const totalParents = input.profileCount + input.permissionSetCount;
  if (totalParents === 0) {
    return "failed";
  }
  return input.failedComponentCount > 0 ? "failed_partial" : "completed";
}