import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import {
  PROJECT_ORIGINAL_FILENAME_MAX_LENGTH,
} from "../projects/project.constants.js";
import { TASK_PROMPT_MAX_LENGTH, TASK_STATUSES, TASK_TITLE_MAX_LENGTH, type TaskStatus } from "./task.constants.js";

export type TaskDocumentFile = {
  _id: Types.ObjectId;
  originalName: string;
  storageKey: string;
  mimeType: string;
  fileSize: number;
  uploadedAt: Date;
};

const taskDocumentSchema = new Schema(
  {
    originalName: {
      type: String,
      required: true,
      trim: true,
      maxlength: PROJECT_ORIGINAL_FILENAME_MAX_LENGTH,
    },
    storageKey: { type: String, required: true, trim: true },
    mimeType: { type: String, required: true, trim: true, maxlength: 180 },
    fileSize: { type: Number, required: true, min: 1 },
    uploadedAt: { type: Date, required: true, default: Date.now },
  },
  { _id: true },
);

const taskSchema = new Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: TASK_TITLE_MAX_LENGTH,
    },
    prompt: {
      type: String,
      required: true,
      trim: true,
      maxlength: TASK_PROMPT_MAX_LENGTH,
    },
    status: {
      type: String,
      required: true,
      enum: TASK_STATUSES,
      default: "draft",
      index: true,
    },
    documents: { type: [taskDocumentSchema], default: [] },
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
      index: true,
    },
    salesforceConnectionId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceConnection",
      index: true,
    },
    organizationName: {
      type: String,
      trim: true,
      maxlength: 200,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
  },
  { timestamps: true },
);

taskSchema.index({ workspaceId: 1, updatedAt: -1 });
taskSchema.index({ workspaceId: 1, salesforceConnectionId: 1, updatedAt: -1 });
taskSchema.index({ workspaceId: 1, status: 1, updatedAt: -1 });

export type TaskDocument = HydratedDocument<{
  title: string;
  prompt: string;
  status: TaskStatus;
  documents: Types.DocumentArray<TaskDocumentFile>;
  workspaceId: Types.ObjectId;
  salesforceConnectionId?: Types.ObjectId;
  organizationName?: string;
  createdBy: Types.ObjectId;
  updatedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}>;

export const Task: Model<TaskDocument> =
  mongoose.models.Task ?? mongoose.model<TaskDocument>("Task", taskSchema);
