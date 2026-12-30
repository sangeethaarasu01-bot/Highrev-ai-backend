import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import {
  TECHNICAL_DESIGN_STATUSES,
  type TechnicalDesignResult,
  type TechnicalDesignStatus,
} from "../technical-design.types.js";

const projectTechnicalDesignVersionSchema = new Schema(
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
    designId: {
      type: Schema.Types.ObjectId,
      ref: "ProjectTechnicalDesign",
      required: true,
      index: true,
    },
    userStoryId: {
      type: Schema.Types.ObjectId,
      ref: "ProjectUserStory",
      required: true,
    },
    storyId: { type: String, required: true, trim: true },
    version: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      enum: TECHNICAL_DESIGN_STATUSES,
      required: true,
    },
    sourceFingerprint: { type: String, required: true },
    modelId: { type: String },
    provider: { type: String },
    jobId: {
      type: Schema.Types.ObjectId,
      ref: "ProjectTechnicalDesignJob",
      required: true,
    },
    result: { type: Schema.Types.Mixed, required: true },
    archivedAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true },
);

projectTechnicalDesignVersionSchema.index(
  { workspaceId: 1, projectId: 1, designId: 1, version: 1 },
  { unique: true },
);

export type ProjectTechnicalDesignVersionDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  projectId: Types.ObjectId;
  designId: Types.ObjectId;
  userStoryId: Types.ObjectId;
  storyId: string;
  version: number;
  status: TechnicalDesignStatus;
  sourceFingerprint: string;
  modelId?: string;
  provider?: string;
  jobId: Types.ObjectId;
  result: TechnicalDesignResult;
  archivedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}>;

export const ProjectTechnicalDesignVersion: Model<ProjectTechnicalDesignVersionDocument> =
  mongoose.models.ProjectTechnicalDesignVersion ??
  mongoose.model<ProjectTechnicalDesignVersionDocument>(
    "ProjectTechnicalDesignVersion",
    projectTechnicalDesignVersionSchema,
  );
