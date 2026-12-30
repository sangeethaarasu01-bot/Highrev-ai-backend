export const CODE_GENERATION_STATUSES = [
  "pending",
  "processing",
  "completed",
  "failed",
  "completed_with_errors",
] as const;
export type CodeGenerationStatus = (typeof CODE_GENERATION_STATUSES)[number];

export const ARTIFACT_ACTIONS = ["create", "reuse", "propose_change"] as const;
export type ArtifactAction = (typeof ARTIFACT_ACTIONS)[number];

export const ARTIFACT_REVIEW_STATUSES = ["draft", "approved", "rejected"] as const;
export type ArtifactReviewStatus = (typeof ARTIFACT_REVIEW_STATUSES)[number];

export const ARTIFACT_CATEGORIES = ["apex", "lwc", "flow", "metadata"] as const;
export type ArtifactCategory = (typeof ARTIFACT_CATEGORIES)[number];

export const ARTIFACT_KINDS = [
  "apex_class",
  "apex_trigger",
  "apex_test",
  "apex_meta",
  "lwc_html",
  "lwc_js",
  "lwc_css",
  "lwc_xml",
  "flow_xml",
  "custom_object",
  "custom_field",
  "validation_rule",
  "permission_set",
] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

export type GeneratedFile = {
  category: ArtifactCategory;
  kind: ArtifactKind;
  apiName: string;
  parentObjectApiName?: string;
  fileName: string;
  packagePath: string;
  language: "apex" | "javascript" | "html" | "css" | "xml";
  content: string;
  originalContent?: string;
  action: ArtifactAction;
  dependencies: string[];
  notes?: string;
};

export type GeneratorContext = {
  projectName: string;
  projectPrompt: string;
  storyJson: string;
  designJson: string;
  inventoryJson: string;
  existingSourceJson?: string;
  apiVersion: string;
};
