import { z } from "zod";
import { USER_STORY_PRIORITIES, USER_STORY_STATUSES } from "./project-analysis.types.js";

export const startRequirementAnalysisSchema = z.object({
  salesforceConnectionId: z.string().min(1).optional(),
});

export const generateUserStoriesSchema = z.object({
  force: z.boolean().optional(),
});

export const createUserStorySchema = z.object({
  feature: z.string().trim().max(200).optional(),
  title: z.string().trim().min(1).max(500),
  description: z.string().trim().min(1).max(8000),
  userRole: z.string().trim().min(1).max(200),
  statement: z.string().trim().min(1).max(2000),
  acceptanceCriteria: z.array(z.string().trim().min(1).max(2000)).min(1).max(20),
  priority: z.enum(USER_STORY_PRIORITIES).default("Medium"),
});

export const updateUserStorySchema = z
  .object({
    feature: z.string().trim().max(200).optional(),
    title: z.string().trim().min(1).max(500).optional(),
    description: z.string().trim().min(1).max(8000).optional(),
    userRole: z.string().trim().min(1).max(200).optional(),
    statement: z.string().trim().min(1).max(2000).optional(),
    acceptanceCriteria: z.array(z.string().trim().min(1).max(2000)).min(1).max(20).optional(),
    priority: z.enum(USER_STORY_PRIORITIES).optional(),
    relatedRequirements: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
    dependencies: z.array(z.string().trim().min(1).max(500)).max(20).optional(),
    salesforceComponents: z.array(z.string().trim().min(1).max(255)).max(20).optional(),
    assumptions: z.array(z.string().trim().min(1).max(2000)).max(20).optional(),
  })
  .refine(
    (value) => Object.values(value).some((item) => item !== undefined),
    { message: "At least one field must be provided" },
  );

export const rejectUserStorySchema = z.object({
  reviewNote: z.string().trim().max(4000).optional(),
});

export const listUserStoriesQuerySchema = z.object({
  workspaceId: z.string().min(1, "workspaceId is required"),
  status: z.enum(USER_STORY_STATUSES).optional(),
});

export const technicalDesignJobQuerySchema = z.object({
  workspaceId: z.string().min(1, "workspaceId is required"),
  storyId: z.string().min(1).optional(),
});

export const startTechnicalDesignSchema = z.object({
  salesforceConnectionId: z.string().min(1).optional(),
  storyIds: z.array(z.string().min(1)).max(80).optional(),
});

export const updateTechnicalDesignSchema = z
  .object({
    implementationSummary: z.string().trim().min(1).max(8000).optional(),
    whatNeedsToBeImplemented: z.string().trim().min(1).max(8000).optional(),
    dependencies: z.array(z.string().trim().min(1).max(2000)).max(40).optional(),
    executionSequence: z.array(z.string().trim().min(1).max(2000)).max(40).optional(),
    technicalConsiderations: z.array(z.string().trim().min(1).max(2000)).max(40).optional(),
    securityConsiderations: z.array(z.string().trim().min(1).max(2000)).max(40).optional(),
    governorLimitConsiderations: z.array(z.string().trim().min(1).max(2000)).max(40).optional(),
    potentialRisks: z.array(z.string().trim().min(1).max(2000)).max(40).optional(),
    assumptions: z.array(z.string().trim().min(1).max(2000)).max(40).optional(),
    missingSalesforceFields: z.array(z.string().trim().min(1).max(2000)).max(40).optional(),
    unclearBusinessRules: z.array(z.string().trim().min(1).max(2000)).max(40).optional(),
    missingPermissions: z.array(z.string().trim().min(1).max(2000)).max(40).optional(),
    unclearAutomationConditions: z.array(z.string().trim().min(1).max(2000)).max(40).optional(),
    ambiguousRequirements: z.array(z.string().trim().min(1).max(2000)).max(40).optional(),
  })
  .refine((value) => Object.values(value).some((item) => item !== undefined), {
    message: "At least one field must be provided",
  });

export const rejectTechnicalDesignSchema = z.object({
  reviewNote: z.string().trim().max(4000).optional(),
});

export type CreateUserStoryInput = z.infer<typeof createUserStorySchema>;
export type UpdateUserStoryInput = z.infer<typeof updateUserStorySchema>;
export type UpdateTechnicalDesignInput = z.infer<typeof updateTechnicalDesignSchema>;
export type StartTechnicalDesignInput = z.infer<typeof startTechnicalDesignSchema>;
