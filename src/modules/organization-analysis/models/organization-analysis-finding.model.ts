import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import {
  ANALYSIS_CATEGORIES,
  ANALYSIS_SEVERITIES,
  type AnalysisCategory,
  type AnalysisFindingStatus,
  type AnalysisSeverity,
} from "../organization-analysis.types.js";

const organizationAnalysisFindingSchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
      index: true,
    },
    salesforceConnectionId: {
      type: Schema.Types.ObjectId,
      ref: "SalesforceConnection",
      required: true,
      index: true,
    },
    analysisJobId: {
      type: Schema.Types.ObjectId,
      ref: "OrganizationAnalysisJob",
      required: true,
      index: true,
    },
    title: { type: String, required: true, maxlength: 500 },
    description: { type: String, required: true, maxlength: 8000 },
    category: {
      type: String,
      enum: ANALYSIS_CATEGORIES,
      required: true,
      index: true,
    },
    severity: {
      type: String,
      enum: ANALYSIS_SEVERITIES,
      required: true,
      index: true,
    },
    affectedComponent: { type: String, required: true, maxlength: 500 },
    componentApiName: { type: String, required: true, maxlength: 255, index: true },
    evidence: { type: String, required: true, maxlength: 8000 },
    technicalExplanation: { type: String, required: true, maxlength: 8000 },
    recommendation: { type: String, required: true, maxlength: 4000 },
    impact: { type: String, required: true, maxlength: 4000 },
    suggestedRemediation: { type: String, required: true, maxlength: 4000 },
    findingStatus: {
      type: String,
      enum: ["open", "acknowledged", "resolved"],
      default: "open",
      index: true,
    },
    severityRank: { type: Number, required: true, index: true },
  },
  { timestamps: true },
);

organizationAnalysisFindingSchema.index({
  workspaceId: 1,
  analysisJobId: 1,
  severity: 1,
  category: 1,
});

export type OrganizationAnalysisFindingDocument = HydratedDocument<{
  workspaceId: Types.ObjectId;
  salesforceConnectionId: Types.ObjectId;
  analysisJobId: Types.ObjectId;
  title: string;
  description: string;
  category: AnalysisCategory;
  severity: AnalysisSeverity;
  affectedComponent: string;
  componentApiName: string;
  evidence: string;
  technicalExplanation: string;
  recommendation: string;
  impact: string;
  suggestedRemediation: string;
  findingStatus: AnalysisFindingStatus;
  severityRank: number;
  createdAt: Date;
  updatedAt: Date;
}>;

export const OrganizationAnalysisFinding: Model<OrganizationAnalysisFindingDocument> =
  mongoose.models.OrganizationAnalysisFinding ??
  mongoose.model<OrganizationAnalysisFindingDocument>(
    "OrganizationAnalysisFinding",
    organizationAnalysisFindingSchema,
  );