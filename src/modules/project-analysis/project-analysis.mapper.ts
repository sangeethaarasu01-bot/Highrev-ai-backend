import type { ProjectDocumentExtractionDocument } from "./models/project-document-extraction.model.js";
import type { ProjectRequirementAnalysisDocument } from "./models/project-requirement-analysis.model.js";
import type { ProjectStoryGenerationDocument } from "./models/project-story-generation.model.js";
import type { ProjectTechnicalDesignDocument } from "./models/project-technical-design.model.js";
import type { ProjectTechnicalDesignJobDocument } from "./models/project-technical-design-job.model.js";
import type { ProjectTechnicalDesignVersionDocument } from "./models/project-technical-design-version.model.js";
import type { ProjectUserStoryDocument } from "./models/project-user-story.model.js";
import type { DocumentExtractionStatus, ProjectJobStatus } from "./project-analysis.types.js";

export function toPublicDocumentExtraction(doc: ProjectDocumentExtractionDocument) {
  return {
    id: doc._id.toString(),
    projectId: doc.projectId.toString(),
    documentId: doc.documentId.toString(),
    originalName: doc.originalName,
    status: doc.status,
    charCount: doc.charCount,
    errorMessage: doc.errorMessage,
    errorCode: doc.errorCode,
    startedAt: doc.startedAt?.toISOString(),
    completedAt: doc.completedAt?.toISOString(),
    failedAt: doc.failedAt?.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function summarizeExtractionStatus(
  items: Array<{ status: DocumentExtractionStatus }>,
): ProjectJobStatus {
  if (items.length === 0) {
    return "completed";
  }
  if (items.some((item) => item.status === "pending" || item.status === "processing")) {
    return "processing";
  }
  const failed = items.filter((item) => item.status === "failed").length;
  if (failed === items.length) {
    return "failed";
  }
  if (failed > 0) {
    return "completed_with_errors";
  }
  return "completed";
}

export function toPublicRequirementAnalysis(job: ProjectRequirementAnalysisDocument) {
  return {
    id: job._id.toString(),
    projectId: job.projectId.toString(),
    status: job.status,
    sourceFingerprint: job.sourceFingerprint,
    salesforceConnectionId: job.salesforceConnectionId?.toString(),
    modelId: job.modelId,
    provider: job.provider,
    chunkCount: job.chunkCount,
    result: job.result,
    errorMessage: job.errorMessage,
    errorCode: job.errorCode,
    startedAt: job.startedAt?.toISOString(),
    completedAt: job.completedAt?.toISOString(),
    failedAt: job.failedAt?.toISOString(),
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

export function toPublicStoryGeneration(job: ProjectStoryGenerationDocument) {
  return {
    id: job._id.toString(),
    projectId: job.projectId.toString(),
    analysisJobId: job.analysisJobId.toString(),
    status: job.status,
    sourceFingerprint: job.sourceFingerprint,
    modelId: job.modelId,
    provider: job.provider,
    storyCount: job.storyCount,
    errorMessage: job.errorMessage,
    errorCode: job.errorCode,
    startedAt: job.startedAt?.toISOString(),
    completedAt: job.completedAt?.toISOString(),
    failedAt: job.failedAt?.toISOString(),
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

export function toPublicUserStory(story: ProjectUserStoryDocument) {
  return {
    id: story._id.toString(),
    projectId: story.projectId.toString(),
    generationJobId: story.generationJobId?.toString(),
    analysisJobId: story.analysisJobId?.toString(),
    storyId: story.storyId,
    feature: story.feature || undefined,
    title: story.title,
    description: story.description,
    userRole: story.userRole,
    statement: story.statement,
    acceptanceCriteria: story.acceptanceCriteria,
    priority: story.priority,
    relatedRequirements: story.relatedRequirements,
    dependencies: story.dependencies,
    salesforceComponents: story.salesforceComponents,
    assumptions: story.assumptions,
    status: story.status,
    reviewNote: story.reviewNote,
    editedAt: story.editedAt?.toISOString(),
    reviewedAt: story.reviewedAt?.toISOString(),
    completedAt: story.completedAt?.toISOString(),
    createdAt: story.createdAt.toISOString(),
    updatedAt: story.updatedAt.toISOString(),
  };
}

export function toPublicTechnicalDesignJob(job: ProjectTechnicalDesignJobDocument) {
  return {
    id: job._id.toString(),
    projectId: job.projectId.toString(),
    status: job.status,
    sourceFingerprint: job.sourceFingerprint,
    salesforceConnectionId: job.salesforceConnectionId?.toString(),
    userStoryIds: job.userStoryIds.map((id) => id.toString()),
    forceRegenerate: job.forceRegenerate,
    modelId: job.modelId,
    provider: job.provider,
    designCount: job.designCount,
    errorMessage: job.errorMessage,
    errorCode: job.errorCode,
    startedAt: job.startedAt?.toISOString(),
    completedAt: job.completedAt?.toISOString(),
    failedAt: job.failedAt?.toISOString(),
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

export function toPublicTechnicalDesign(design: ProjectTechnicalDesignDocument) {
  return {
    id: design._id.toString(),
    projectId: design.projectId.toString(),
    userStoryId: design.userStoryId.toString(),
    storyId: design.storyId,
    jobId: design.jobId.toString(),
    version: design.version,
    status: design.status,
    sourceFingerprint: design.sourceFingerprint,
    modelId: design.modelId,
    provider: design.provider,
    result: design.result,
    reviewNote: design.reviewNote,
    editedAt: design.editedAt?.toISOString(),
    reviewedAt: design.reviewedAt?.toISOString(),
    createdAt: design.createdAt.toISOString(),
    updatedAt: design.updatedAt.toISOString(),
  };
}

export function toPublicTechnicalDesignVersion(
  version: ProjectTechnicalDesignVersionDocument,
) {
  return {
    id: version._id.toString(),
    designId: version.designId.toString(),
    storyId: version.storyId,
    version: version.version,
    status: version.status,
    sourceFingerprint: version.sourceFingerprint,
    modelId: version.modelId,
    provider: version.provider,
    archivedAt: version.archivedAt.toISOString(),
    createdAt: version.createdAt.toISOString(),
  };
}
