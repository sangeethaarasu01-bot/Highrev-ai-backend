import { z } from "zod";
import {
  TEST_SUITE_LIST_FILTERS,
  TEST_SUITE_NAME_MAX_LENGTH,
  TEST_SUITE_PROMPT_MAX_LENGTH,
} from "./test-suite.constants.js";

export const createTestSuiteSchema = z.object({
  name: z
    .string({ required_error: "Test suite title is required" })
    .trim()
    .min(1, "Test suite title is required")
    .max(
      TEST_SUITE_NAME_MAX_LENGTH,
      `Test suite title must be ${TEST_SUITE_NAME_MAX_LENGTH} characters or fewer`,
    ),
  prompt: z
    .string({ required_error: "Prompt for creating test scenarios is required" })
    .trim()
    .min(1, "Prompt for creating test scenarios is required")
    .max(
      TEST_SUITE_PROMPT_MAX_LENGTH,
      `Prompt must be ${TEST_SUITE_PROMPT_MAX_LENGTH} characters or fewer`,
    ),
});

export const testSuiteWorkspaceQuerySchema = z.object({
  workspaceId: z.string().min(1, "workspaceId is required"),
});

export const listTestSuitesQuerySchema = testSuiteWorkspaceQuerySchema.extend({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  search: z.string().trim().max(200).optional(),
  lastRunResult: z.enum(TEST_SUITE_LIST_FILTERS).optional(),
});

export const testSuiteIdParamSchema = z.object({
  testSuiteId: z.string().min(1, "testSuiteId is required"),
});

export type CreateTestSuiteInput = z.infer<typeof createTestSuiteSchema>;
export type ListTestSuitesQuery = z.infer<typeof listTestSuitesQuerySchema>;
