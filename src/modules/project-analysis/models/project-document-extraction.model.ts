import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import {
  DOCUMENT_EXTRACTION_STATUSES,
  type DocumentExtractionStatus,
} from "../project-analysis.types.js";

const projectDocumentExtractionSchema = new Schema(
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
    documentId: { type: Schema.Types.ObjectId, required: true },
    originalName: { type: String, required: true },
    status: {
      type: String,
      enum: DOCUMENT_EXTRACTION_STATUSES,
      default: "pending",
      index: true,
    },
    extractedText: { type: String, default: "" },
    charCount: { type: Number, default: 0 },
    textHash: { type: String },
    errorMessage: { type: String },
    errorCode: { type: String },
    startedAt: { type: Date },
    completedAt: { type: Date },
    failedAt: { type: Date },
  },
  { timestamps: true },
);

projectDocumentExtractionSchema.index(
  { workspaceId: 1, projectId: 1, documentId: 1 },
  { unique: true },
);

export type ProjectDocumentExtractionDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  projectId: Types.ObjectId;
  documentId: Types.ObjectId;
  originalName: string;
  status: DocumentExtractionStatus;
  extractedText: string;
  charCount: number;
  textHash?: string;
  errorMessage?: string;
  errorCode?: string;
  startedAt?: Date;
  completedAt?: Date;
  failedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}>;

export const ProjectDocumentExtraction: Model<ProjectDocumentExtractionDocument> =
  mongoose.models.ProjectDocumentExtraction ??
  mongoose.model<ProjectDocumentExtractionDocument>(
    "ProjectDocumentExtraction",
    projectDocumentExtractionSchema,
  );
