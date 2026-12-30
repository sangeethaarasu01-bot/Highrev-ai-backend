import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import {
  COMPONENT_EXISTENCE,
  SALESFORCE_COMPONENT_TYPES,
  TECHNICAL_DESIGN_STATUSES,
  type TechnicalDesignResult,
  type TechnicalDesignStatus,
} from "../technical-design.types.js";

const componentMappingSchema = new Schema(
  {
    componentType: { type: String, enum: SALESFORCE_COMPONENT_TYPES, required: true },
    apiName: { type: String, required: true, maxlength: 255 },
    parentObjectApiName: { type: String, maxlength: 255 },
    existence: { type: String, enum: COMPONENT_EXISTENCE, required: true },
    reusable: { type: Boolean, required: true, default: false },
    rationale: { type: String, required: true, maxlength: 4000 },
  },
  { _id: false },
);

const acceptanceMappingSchema = new Schema(
  {
    criterion: { type: String, required: true, maxlength: 2000 },
    technicalImplementation: { type: String, required: true, maxlength: 4000 },
    validationApproach: { type: String, required: true, maxlength: 4000 },
    unmappedReason: { type: String, maxlength: 2000 },
  },
  { _id: false },
);

const implementationApproachSchema = new Schema(
  {
    summary: { type: String, required: true, maxlength: 8000 },
    whatNeedsToBeImplemented: { type: String, required: true, maxlength: 8000 },
    componentsInvolved: { type: [String], default: [] },
    whyEachComponentIsRequired: { type: [String], default: [] },
    dependencies: { type: [String], default: [] },
    executionSequence: { type: [String], default: [] },
    technicalConsiderations: { type: [String], default: [] },
    securityConsiderations: { type: [String], default: [] },
    governorLimitConsiderations: { type: [String], default: [] },
    potentialRisks: { type: [String], default: [] },
  },
  { _id: false },
);

const missingInformationSchema = new Schema(
  {
    missingSalesforceFields: { type: [String], default: [] },
    unclearBusinessRules: { type: [String], default: [] },
    missingPermissions: { type: [String], default: [] },
    unclearAutomationConditions: { type: [String], default: [] },
    ambiguousRequirements: { type: [String], default: [] },
  },
  { _id: false },
);

const resultSchema = new Schema(
  {
    storyId: { type: String, required: true },
    storyTitle: { type: String, required: true },
    storyDescription: { type: String, required: true },
    acceptanceCriteria: { type: [String], default: [] },
    components: { type: [componentMappingSchema], default: [] },
    reusableComponents: { type: [String], default: [] },
    implementationApproach: { type: implementationApproachSchema, required: true },
    acceptanceCriteriaMappings: { type: [acceptanceMappingSchema], default: [] },
    missingInformation: { type: missingInformationSchema, required: true },
    assumptions: { type: [String], default: [] },
    inventoryCorrections: { type: [String], default: [] },
  },
  { _id: false },
);

const projectTechnicalDesignSchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
      index: true,
    },
    projectId: {
      type: Schema.Types.ObjectId,
      ref: "Project",
      required: true,
      index: true,
    },
    userStoryId: {
      type: Schema.Types.ObjectId,
      ref: "ProjectUserStory",
      required: true,
      index: true,
    },
    storyId: { type: String, required: true, trim: true },
    jobId: {
      type: Schema.Types.ObjectId,
      ref: "ProjectTechnicalDesignJob",
      required: true,
      index: true,
    },
    version: { type: Number, required: true, min: 1, default: 1 },
    status: {
      type: String,
      enum: TECHNICAL_DESIGN_STATUSES,
      default: "draft",
      index: true,
    },
    sourceFingerprint: { type: String, required: true, index: true },
    modelId: { type: String },
    provider: { type: String },
    result: { type: resultSchema, required: true },
    reviewNote: { type: String, maxlength: 4000 },
    editedAt: { type: Date },
    reviewedAt: { type: Date },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

projectTechnicalDesignSchema.index({ workspaceId: 1, projectId: 1, storyId: 1 }, { unique: true });
projectTechnicalDesignSchema.index({ workspaceId: 1, projectId: 1, userStoryId: 1 }, { unique: true });
projectTechnicalDesignSchema.index({ workspaceId: 1, projectId: 1, status: 1, updatedAt: -1 });

export type ProjectTechnicalDesignDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  projectId: Types.ObjectId;
  userStoryId: Types.ObjectId;
  storyId: string;
  jobId: Types.ObjectId;
  version: number;
  status: TechnicalDesignStatus;
  sourceFingerprint: string;
  modelId?: string;
  provider?: string;
  result: TechnicalDesignResult;
  reviewNote?: string;
  editedAt?: Date;
  reviewedAt?: Date;
  reviewedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}>;

export const ProjectTechnicalDesign: Model<ProjectTechnicalDesignDocument> =
  mongoose.models.ProjectTechnicalDesign ??
  mongoose.model<ProjectTechnicalDesignDocument>(
    "ProjectTechnicalDesign",
    projectTechnicalDesignSchema,
  );
