export const TEST_SUITE_NAME_MAX_LENGTH = 200;
export const TEST_SUITE_PROMPT_MAX_LENGTH = 8_000;

export const TEST_SUITE_LAST_RUN_RESULTS = ["passed", "failed", "partial"] as const;

export type TestSuiteLastRunResult = (typeof TEST_SUITE_LAST_RUN_RESULTS)[number];

export const TEST_SUITE_LAST_RUN_RESULT_LABELS: Record<TestSuiteLastRunResult, string> = {
  passed: "Passed",
  failed: "Failed",
  partial: "Partial",
};

export const TEST_SUITE_LIST_FILTERS = ["never", "passed", "failed", "partial"] as const;

export type TestSuiteListFilter = (typeof TEST_SUITE_LIST_FILTERS)[number];
