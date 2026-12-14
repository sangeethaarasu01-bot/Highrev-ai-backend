import { z } from "zod";
import { ANALYSIS_CATEGORIES, ANALYSIS_SEVERITIES } from "./organization-analysis.types.js";

export const organizationAnalysisWorkspaceQuerySchema = z.object({
  workspaceId: z.string().min(1),
});

export const startOrganizationAnalysisBodySchema = z.object({
  workspaceId: z.string().min(1),
  salesforceConnectionId: z.string().min(1),
});

export const organizationAnalysisListQuerySchema = z.object({
  workspaceId: z.string().min(1),
  salesforceConnectionId: z.string().min(1).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const organizationAnalysisFindingsQuerySchema = z.object({
  workspaceId: z.string().min(1),
  severity: z.enum(ANALYSIS_SEVERITIES).optional(),
  category: z.enum(ANALYSIS_CATEGORIES).optional(),
  search: z.string().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const organizationAnalysisJobIdParamSchema = z.object({
  jobId: z.string().min(1),
});

export const organizationAnalysisFindingIdParamSchema = z.object({
  findingId: z.string().min(1),
});