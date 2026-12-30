import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import {
  USER_STORY_PRIORITIES,
  USER_STORY_STATUSES,
  type UserStoryPriority,
  type UserStoryStatus,
} from "../project-analysis.types.js";

const projectUserStorySchema = new Schema(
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
    // Absent for stories added manually.
    generationJobId: {
      type: Schema.Types.ObjectId,
      ref: "ProjectStoryGeneration",
      index: true,
    },
    analysisJobId: {
      type: Schema.Types.ObjectId,
      ref: "ProjectRequirementAnalysis",
    },
    storyId: { type: String, required: true, trim: true },
    feature: { type: String, trim: true, maxlength: 200 },
    title: { type: String, required: true, trim: true, maxlength: 500 },
    description: { type: String, required: true, maxlength: 8000 },
    userRole: { type: String, required: true, maxlength: 200 },
    statement: { type: String, required: true, maxlength: 2000 },
    acceptanceCriteria: { type: [String], default: [] },
    priority: {
      type: String,
      enum: USER_STORY_PRIORITIES,
      required: true,
    },
    relatedRequirements: { type: [String], default: [] },
    dependencies: { type: [String], default: [] },
    salesforceComponents: { type: [String], default: [] },
    assumptions: { type: [String], default: [] },
    status: {
      type: String,
      enum: USER_STORY_STATUSES,
      default: "draft",
      index: true,
    },
    reviewNote: { type: String, maxlength: 4000 },
    editedAt: { type: Date },
    reviewedAt: { type: Date },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
    completedAt: { type: Date },
    completedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

projectUserStorySchema.index({ workspaceId: 1, projectId: 1, storyId: 1 }, { unique: true });
projectUserStorySchema.index({ workspaceId: 1, projectId: 1, status: 1, createdAt: 1 });

export type ProjectUserStoryDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  projectId: Types.ObjectId;
  generationJobId?: Types.ObjectId;
  analysisJobId?: Types.ObjectId;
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
  status: UserStoryStatus;
  reviewNote?: string;
  editedAt?: Date;
  reviewedAt?: Date;
  reviewedBy?: Types.ObjectId;
  completedAt?: Date;
  completedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}>;

export const ProjectUserStory: Model<ProjectUserStoryDocument> =
  mongoose.models.ProjectUserStory ??
  mongoose.model<ProjectUserStoryDocument>("ProjectUserStory", projectUserStorySchema);
