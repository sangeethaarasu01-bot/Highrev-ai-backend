import type { Types } from "mongoose";

export const TECHNICAL_DESIGN_STATUSES = ["draft", "approved", "rejected"] as const;
export type TechnicalDesignStatus = (typeof TECHNICAL_DESIGN_STATUSES)[number];

export const SALESFORCE_COMPONENT_TYPES = [
  "standard_object",
  "custom_object",
  "existing_field",
  "new_field",
  "relationship",
  "apex_class",
  "apex_trigger",
  "record_triggered_flow",
  "screen_flow",
  "lwc",
  "validation_rule",
  "permission_set",
  "profile",
] as const;
export type SalesforceComponentType = (typeof SALESFORCE_COMPONENT_TYPES)[number];

export const COMPONENT_EXISTENCE = ["existing", "proposed"] as const;
export type ComponentExistence = (typeof COMPONENT_EXISTENCE)[number];

export type SalesforceComponentMapping = {
  componentType: SalesforceComponentType;
  apiName: string;
  parentObjectApiName?: string;
  existence: ComponentExistence;
  reusable: boolean;
  rationale: string;
};

export type AcceptanceCriterionMapping = {
  criterion: string;
  technicalImplementation: string;
  validationApproach: string;
  unmappedReason?: string;
};

export type ImplementationApproach = {
  summary: string;
  whatNeedsToBeImplemented: string;
  componentsInvolved: string[];
  whyEachComponentIsRequired: string[];
  dependencies: string[];
  executionSequence: string[];
  technicalConsiderations: string[];
  securityConsiderations: string[];
  governorLimitConsiderations: string[];
  potentialRisks: string[];
};

export type TechnicalDesignMissingInformation = {
  missingSalesforceFields: string[];
  unclearBusinessRules: string[];
  missingPermissions: string[];
  unclearAutomationConditions: string[];
  ambiguousRequirements: string[];
};

export type TechnicalDesignResult = {
  storyId: string;
  storyTitle: string;
  storyDescription: string;
  acceptanceCriteria: string[];
  components: SalesforceComponentMapping[];
  reusableComponents: string[];
  implementationApproach: ImplementationApproach;
  acceptanceCriteriaMappings: AcceptanceCriterionMapping[];
  missingInformation: TechnicalDesignMissingInformation;
  assumptions: string[];
  inventoryCorrections: string[];
};

export type SalesforceComponentInventory = {
  objects: Array<{ apiName: string; label: string; custom: boolean }>;
  fields: Array<{
    objectApiName: string;
    apiName: string;
    dataType: string;
    required: boolean;
  }>;
  relationships: Array<{
    sourceObject: string;
    sourceField?: string;
    targetObject: string;
    relationshipType: string;
  }>;
  apexClasses: Array<{ name: string }>;
  apexTriggers: Array<{ name: string; relatedObject: string }>;
  flows: Array<{
    apiName: string;
    processType: string;
    triggerObject?: string;
    triggerType?: string;
  }>;
  lwcBundles: Array<{ developerName: string }>;
  validationRules: Array<{ objectApiName: string; apiName: string }>;
  permissionSets: Array<{ apiName: string; label: string }>;
  profiles: Array<{ name: string }>;
  coverageGaps: string[];
  snapshotRefs: Array<{
    snapshotKind: string;
    snapshotId: Types.ObjectId;
    version: number;
    status: string;
  }>;
};
