import type { ProjectCodeGenerationJobDocument } from "./models/project-code-generation-job.model.js";
import type { ProjectGeneratedArtifactDocument } from "./models/project-generated-artifact.model.js";
import type { ProjectGeneratedArtifactVersionDocument } from "./models/project-generated-artifact-version.model.js";

export function toPublicCodeGenerationJob(job: ProjectCodeGenerationJobDocument) {
  return {
    id: job._id.toString(),
    projectId: job.projectId.toString(),
    status: job.status,
    sourceFingerprint: job.sourceFingerprint,
    salesforceConnectionId: job.salesforceConnectionId?.toString(),
    technicalDesignIds: job.technicalDesignIds.map((id) => id.toString()),
    forceRegenerate: job.forceRegenerate,
    modelId: job.modelId,
    provider: job.provider,
    artifactCount: job.artifactCount,
    errorMessage: job.errorMessage,
    errorCode: job.errorCode,
    startedAt: job.startedAt?.toISOString(),
    completedAt: job.completedAt?.toISOString(),
    failedAt: job.failedAt?.toISOString(),
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

export function toPublicGeneratedArtifact(
  artifact: ProjectGeneratedArtifactDocument,
  options?: { includeSource?: boolean },
) {
  return {
    id: artifact._id.toString(),
    projectId: artifact.projectId.toString(),
    userStoryId: artifact.userStoryId.toString(),
    technicalDesignId: artifact.technicalDesignId.toString(),
    jobId: artifact.jobId.toString(),
    storyId: artifact.storyId,
    category: artifact.category,
    kind: artifact.kind,
    apiName: artifact.apiName,
    parentObjectApiName: artifact.parentObjectApiName,
    fileName: artifact.fileName,
    packagePath: artifact.packagePath,
    language: artifact.language,
    action: artifact.action,
    status: artifact.status,
    version: artifact.version,
    dependencies: artifact.dependencies,
    notes: artifact.notes,
    modelId: artifact.modelId,
    provider: artifact.provider,
    reviewNote: artifact.reviewNote,
    editedAt: artifact.editedAt?.toISOString(),
    reviewedAt: artifact.reviewedAt?.toISOString(),
    createdAt: artifact.createdAt.toISOString(),
    updatedAt: artifact.updatedAt.toISOString(),
    content: options?.includeSource ? artifact.content : undefined,
    originalContent: options?.includeSource ? artifact.originalContent : undefined,
  };
}

export function toPublicArtifactVersion(version: ProjectGeneratedArtifactVersionDocument) {
  return {
    id: version._id.toString(),
    artifactId: version.artifactId.toString(),
    version: version.version,
    status: version.status,
    action: version.action,
    packagePath: version.packagePath,
    content: version.content,
    originalContent: version.originalContent,
    archivedAt: version.archivedAt.toISOString(),
    createdAt: version.createdAt.toISOString(),
  };
}
