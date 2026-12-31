import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import { PROJECT_ORIGINAL_FILENAME_MAX_LENGTH } from "../projects/project.constants.js";
import {
  TEST_SUITE_LAST_RUN_RESULTS,
  TEST_SUITE_NAME_MAX_LENGTH,
  TEST_SUITE_PROMPT_MAX_LENGTH,
  type TestSuiteLastRunResult,
} from "./test-suite.constants.js";

export type TestSuiteDocumentFile = {
  _id: Types.ObjectId;
  originalName: string;
  storageKey: string;
  mimeType: string;
  fileSize: number;
  uploadedAt: Date;
};

const testSuiteDocumentSchema = new Schema(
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

const testSuiteSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: TEST_SUITE_NAME_MAX_LENGTH,
    },
    prompt: {
      type: String,
      required: true,
      trim: true,
      maxlength: TEST_SUITE_PROMPT_MAX_LENGTH,
    },
    documents: { type: [testSuiteDocumentSchema], default: [] },
    testCaseCount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    lastRunAt: {
      type: Date,
      default: null,
    },
    lastRunResult: {
      type: String,
      enum: TEST_SUITE_LAST_RUN_RESULTS,
      default: null,
    },
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
      index: true,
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

testSuiteSchema.index({ workspaceId: 1, createdAt: -1 });
testSuiteSchema.index({ workspaceId: 1, lastRunResult: 1, createdAt: -1 });

export type TestSuiteDocument = HydratedDocument<{
  name: string;
  prompt: string;
  documents: Types.DocumentArray<TestSuiteDocumentFile>;
  testCaseCount: number;
  lastRunAt: Date | null;
  lastRunResult: TestSuiteLastRunResult | null;
  workspaceId: Types.ObjectId;
  createdBy: Types.ObjectId;
  updatedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}>;

export const TestSuite: Model<TestSuiteDocument> =
  mongoose.models.TestSuite ?? mongoose.model<TestSuiteDocument>("TestSuite", testSuiteSchema);
