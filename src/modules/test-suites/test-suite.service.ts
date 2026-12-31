import mongoose, { type FilterQuery } from "mongoose";
import { assertActiveWorkspaceMembership } from "../../database/tenant/tenant-access.js";
import { AppError } from "../../middleware/error-handler.js";
import {
  cleanupStoredDocuments,
  type ProjectDocumentStorage,
} from "../projects/project-document-storage.js";
import {
  type IncomingProjectFile,
  validateProjectFiles,
} from "../projects/project-file.validation.js";
import { User } from "../users/user.model.js";
import { toPublicTestSuite, type PublicTestSuite } from "./test-suite.mapper.js";
import { TestSuite, type TestSuiteDocument } from "./test-suite.model.js";
import type { CreateTestSuiteInput, ListTestSuitesQuery } from "./test-suite.validation.js";

export type TestSuiteServiceLimits = {
  maxFileBytes: number;
  maxDocuments: number;
};

export type TestSuiteServiceDeps = {
  storage: ProjectDocumentStorage;
  limits: TestSuiteServiceLimits;
};

function parsePagination(page: number, limit: number) {
  return { skip: (page - 1) * limit, limit };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function loadTestSuiteForWorkspace(
  workspaceId: string,
  testSuiteId: string,
): Promise<TestSuiteDocument> {
  if (!mongoose.isValidObjectId(testSuiteId)) {
    throw new AppError("Test suite not found", 404);
  }

  const suite = await TestSuite.findOne({ _id: testSuiteId, workspaceId })
    .populate("createdBy", "fullName")
    .populate("updatedBy", "fullName");
  if (!suite) {
    throw new AppError("Test suite not found", 404);
  }
  return suite;
}

export function createTestSuiteService(deps: TestSuiteServiceDeps) {
  async function createTestSuite(
    userId: string,
    workspaceId: string,
    input: CreateTestSuiteInput,
    files: IncomingProjectFile[],
  ): Promise<PublicTestSuite> {
    await assertActiveWorkspaceMembership(userId, workspaceId);

    const creator = await User.findById(userId).select("fullName");
    if (!creator) {
      throw new AppError("User not found", 404);
    }

    const validatedFiles = validateProjectFiles(files, deps.limits);
    const storedKeys: string[] = [];

    try {
      const storedDocuments = [];
      for (const file of validatedFiles) {
        const stored = await deps.storage.store({
          workspaceId,
          extension: file.extension,
          buffer: file.buffer,
        });
        storedKeys.push(stored.storageKey);
        storedDocuments.push({
          originalName: file.originalName,
          storageKey: stored.storageKey,
          mimeType: file.mimeType,
          fileSize: stored.byteLength,
          uploadedAt: new Date(),
        });
      }

      const [suite] = await TestSuite.create([
        {
          name: input.name,
          prompt: input.prompt,
          documents: storedDocuments,
          testCaseCount: 0,
          lastRunAt: null,
          lastRunResult: null,
          workspaceId,
          createdBy: userId,
          updatedBy: userId,
        },
      ]);

      if (!suite) {
        throw new AppError("Unable to create test suite", 500);
      }

      await suite.populate("createdBy", "fullName");
      await suite.populate("updatedBy", "fullName");
      return toPublicTestSuite(suite);
    } catch (error) {
      await cleanupStoredDocuments(deps.storage, storedKeys);
      throw error;
    }
  }

  async function listTestSuites(
    userId: string,
    query: ListTestSuitesQuery,
  ): Promise<{
    testSuites: PublicTestSuite[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof TestSuite> = { workspaceId: query.workspaceId };

    if (query.lastRunResult === "never") {
      filter.lastRunAt = null;
    } else if (query.lastRunResult) {
      filter.lastRunResult = query.lastRunResult;
    }
    if (query.search) {
      filter.name = { $regex: escapeRegex(query.search), $options: "i" };
    }

    const [testSuites, total] = await Promise.all([
      TestSuite.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate("createdBy", "fullName")
        .populate("updatedBy", "fullName"),
      TestSuite.countDocuments(filter),
    ]);

    return {
      testSuites: testSuites.map(toPublicTestSuite),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 0,
      },
    };
  }

  async function getTestSuite(
    userId: string,
    workspaceId: string,
    testSuiteId: string,
  ): Promise<PublicTestSuite> {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const suite = await loadTestSuiteForWorkspace(workspaceId, testSuiteId);
    return toPublicTestSuite(suite);
  }

  return {
    createTestSuite,
    listTestSuites,
    getTestSuite,
  };
}
