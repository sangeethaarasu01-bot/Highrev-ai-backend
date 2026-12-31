import type { TestSuiteDocument, TestSuiteDocumentFile } from "./test-suite.model.js";
import {
  TEST_SUITE_LAST_RUN_RESULT_LABELS,
  type TestSuiteLastRunResult,
} from "./test-suite.constants.js";

export type PublicTestSuiteUser = {
  id: string;
  fullName: string;
};

export type PublicTestSuiteDocument = {
  id: string;
  originalName: string;
  mimeType: string;
  fileSize: number;
  uploadedAt: string;
};

export type PublicTestSuite = {
  id: string;
  workspaceId: string;
  name: string;
  prompt: string;
  documents: PublicTestSuiteDocument[];
  documentCount: number;
  testCaseCount: number;
  lastRunAt: string | null;
  lastRunResult: TestSuiteLastRunResult | null;
  lastRunResultLabel: string | null;
  createdBy: PublicTestSuiteUser;
  updatedBy: PublicTestSuiteUser;
  createdAt: string;
  updatedAt: string;
};

function toPublicDocument(document: TestSuiteDocumentFile): PublicTestSuiteDocument {
  return {
    id: document._id.toString(),
    originalName: document.originalName,
    mimeType: document.mimeType,
    fileSize: document.fileSize,
    uploadedAt: document.uploadedAt.toISOString(),
  };
}

type PopulatedUser = {
  _id: { toString(): string };
  fullName?: string;
};

function toPublicUser(
  user: TestSuiteDocument["createdBy"] | PopulatedUser,
): PublicTestSuiteUser {
  if (typeof user === "object" && user && "fullName" in user) {
    const populated = user as PopulatedUser;
    return {
      id: populated._id.toString(),
      fullName: populated.fullName?.trim() || "Unknown",
    };
  }
  return {
    id: user.toString(),
    fullName: "Unknown",
  };
}

export function toPublicTestSuite(suite: TestSuiteDocument): PublicTestSuite {
  const lastRunResult = suite.lastRunResult ?? null;
  const documents = suite.documents.map(toPublicDocument);
  return {
    id: suite._id.toString(),
    workspaceId: suite.workspaceId.toString(),
    name: suite.name,
    prompt: suite.prompt,
    documents,
    documentCount: documents.length,
    testCaseCount: suite.testCaseCount,
    lastRunAt: suite.lastRunAt ? suite.lastRunAt.toISOString() : null,
    lastRunResult,
    lastRunResultLabel: lastRunResult
      ? TEST_SUITE_LAST_RUN_RESULT_LABELS[lastRunResult]
      : null,
    createdBy: toPublicUser(suite.createdBy),
    updatedBy: toPublicUser(suite.updatedBy),
    createdAt: suite.createdAt.toISOString(),
    updatedAt: suite.updatedAt.toISOString(),
  };
}
