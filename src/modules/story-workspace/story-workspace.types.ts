export const WORKSPACE_SECTIONS = ["design", "code", "records", "tests"] as const;
export type WorkspaceSection = (typeof WORKSPACE_SECTIONS)[number];

export const TEST_CATEGORIES = ["ui", "api"] as const;
export type TestCategory = (typeof TEST_CATEGORIES)[number];

export type TestStatus = "not_run" | "passed" | "failed";

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  author?: string;
  applied?: boolean;
  createdAt: string;
};

export type WorkspaceTask = {
  id: string;
  kind: "chat" | "generate" | "run";
  status: "processing" | "completed" | "failed";
  /** Scenarios covered by a test run; empty means all. */
  targetIds?: string[];
  errorMessage?: string;
  startedAt: string;
};

export type DataRecordSet = {
  id: string;
  objectApiName: string;
  purpose: string;
  fields: string[];
  rows: string[][];
};

export type TestStep = {
  title: string;
  description: string;
  status: TestStatus;
  detail?: string;
};

export type TestScenario = {
  id: string;
  title: string;
  category: TestCategory;
  criteria: string;
  status: TestStatus;
  summary?: string;
  lastRunAt?: string;
  steps: TestStep[];
};
