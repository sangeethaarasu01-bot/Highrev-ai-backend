import mongoose, { Schema, type Model, type Types } from "mongoose";
import type { DeploymentRun } from "../deployment/deployment.types.js";
import type {
  ChatMessage,
  DataRecordSet,
  TestScenario,
  WorkspaceSection,
  WorkspaceTask,
} from "./story-workspace.types.js";

export type StoryWorkspaceData = {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  projectId: Types.ObjectId;
  userStoryId: Types.ObjectId;
  tasks: Partial<Record<WorkspaceSection, WorkspaceTask>>;
  chats: Partial<Record<WorkspaceSection, ChatMessage[]>>;
  records: DataRecordSet[];
  recordsNote?: string;
  tests: TestScenario[];
  deployment?: DeploymentRun;
  /** Most recent finished runs, newest last. */
  deploymentHistory?: DeploymentRun[];
  codeDocument?: { content: string; fingerprint: string; generatedAt: string };
  createdAt: Date;
  updatedAt: Date;
};

const storyWorkspaceSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true, index: true },
    userStoryId: {
      type: Schema.Types.ObjectId,
      ref: "ProjectUserStory",
      required: true,
      unique: true,
    },
    tasks: { type: Schema.Types.Mixed, default: () => ({}) },
    chats: { type: Schema.Types.Mixed, default: () => ({}) },
    records: { type: Schema.Types.Mixed, default: () => [] },
    recordsNote: { type: String },
    tests: { type: Schema.Types.Mixed, default: () => [] },
    deployment: { type: Schema.Types.Mixed },
    deploymentHistory: { type: Schema.Types.Mixed },
    codeDocument: { type: Schema.Types.Mixed },
  },
  { timestamps: true, minimize: false },
);

export const StoryWorkspace: Model<StoryWorkspaceData> =
  (mongoose.models.StoryWorkspace as Model<StoryWorkspaceData> | undefined) ??
  mongoose.model<StoryWorkspaceData>("StoryWorkspace", storyWorkspaceSchema);
