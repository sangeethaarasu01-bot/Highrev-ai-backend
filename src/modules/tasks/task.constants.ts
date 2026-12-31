export const TASK_TITLE_MAX_LENGTH = 200;
export const TASK_PROMPT_MAX_LENGTH = 8_000;

export const TASK_STATUSES = [
  "draft",
  "testing",
  "deployment_package_in_review",
] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  draft: "Draft",
  testing: "Testing",
  deployment_package_in_review: "Deployment package in review",
};
