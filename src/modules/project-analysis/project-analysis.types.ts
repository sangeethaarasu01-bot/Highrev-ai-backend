export const PROJECT_JOB_STATUSES = [
  "pending",
  "processing",
  "completed",
  "failed",
  "completed_with_errors",
] as const;

export type ProjectJobStatus = (typeof PROJECT_JOB_STATUSES)[number];

export const DOCUMENT_EXTRACTION_STATUSES = [
  "pending",
  "processing",
  "completed",
  "failed",
] as const;

export type DocumentExtractionStatus = (typeof DOCUMENT_EXTRACTION_STATUSES)[number];

export const USER_STORY_PRIORITIES = ["Critical", "High", "Medium", "Low"] as const;
export type UserStoryPriority = (typeof USER_STORY_PRIORITIES)[number];

export const USER_STORY_STATUSES = ["draft", "approved", "rejected"] as const;
export type UserStoryStatus = (typeof USER_STORY_STATUSES)[number];

export type RequirementItem = {
  id: string;
  title: string;
  description: string;
  source?: string;
};

export type SalesforceObjectHint = {
  objectApiName: string;
  fields: string[];
  notes?: string;
};

export type RequirementAnalysisResult = {
  businessRequirements: RequirementItem[];
  functionalRequirements: RequirementItem[];
  nonFunctionalRequirements: RequirementItem[];
  businessRules: RequirementItem[];
  userRoles: string[];
  salesforceObjects: SalesforceObjectHint[];
  integrations: RequirementItem[];
  technicalConstraints: RequirementItem[];
  missingInformation: string[];
  clarificationQuestions: string[];
  assumptions: string[];
};

export type GeneratedUserStory = {
  storyId: string;
  feature?: string;
  title: string;
  description: string;
  userRole: string;
  statement: string;
  acceptanceCriteria: string[];
  priority: UserStoryPriority;
  relatedRequirements: string[];
  dependencies: string[];
  salesforceComponents: string[];
  assumptions: string[];
};
