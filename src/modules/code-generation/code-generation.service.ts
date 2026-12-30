import { createHash } from "node:crypto";
import mongoose from "mongoose";
import type { Logger } from "pino";
import type { Env } from "../../config/env.js";
import { assertActiveWorkspaceMembership } from "../../database/tenant/tenant-access.js";
import { AppError } from "../../middleware/error-handler.js";
import type { ClaudeClient } from "../organization-analysis/claude.client.js";
import { createInProcessMetadataQueue } from "../salesforce/metadata/metadata-queue.js";
import { SalesforceConnection } from "../salesforce/salesforce-connection.model.js";
import { SalesforceMetadataSnapshot } from "../salesforce/metadata/models/salesforce-metadata-snapshot.model.js";
import { Project } from "../projects/project.model.js";
import { ProjectTechnicalDesign } from "../project-analysis/models/project-technical-design.model.js";
import {
  buildSalesforceComponentInventory,
  emptySalesforceComponentInventory,
} from "../project-analysis/salesforce-component-inventory.js";
import { createCodeGenerationProcessor } from "./code-generation.processor.js";
import {
  toPublicArtifactVersion,
  toPublicCodeGenerationJob,
  toPublicGeneratedArtifact,
} from "./code-generation.mapper.js";
import type {
  StartCodeGenerationInput,
  UpdateGeneratedArtifactInput,
} from "./code-generation.validation.js";
import {
  assertApprovedDesignStatus,
  getCriticalDependencyBlockers,
} from "./generation-eligibility.js";
import { ProjectCodeGenerationJob } from "./models/project-code-generation-job.model.js";
import { ProjectGeneratedArtifact } from "./models/project-generated-artifact.model.js";
import { ProjectGeneratedArtifactVersion } from "./models/project-generated-artifact-version.model.js";
import { buildPackageXml, deployableFiles } from "./package-xml.js";
import { failStaleCodeGenerationJobs } from "./stale-jobs.js";
import { createStoreZip } from "./zip-store.js";

export type CodeGenerationServiceDeps = {
  env: Env;
  logger?: Logger;
  createClaude?: (input: { apiKey: string; model: string }) => ClaudeClient;
};

function fingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function createCodeGenerationService(deps: CodeGenerationServiceDeps) {
  const queue = createInProcessMetadataQueue(createCodeGenerationProcessor(deps));

  async function loadProject(userId: string, workspaceId: string, projectId: string) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    if (!mongoose.isValidObjectId(projectId)) {
      throw new AppError("Project not found", 404);
    }
    const project = await Project.findOne({ _id: projectId, workspaceId });
    if (!project) {
      throw new AppError("Project not found", 404);
    }
    return project;
  }

  async function resolveSalesforceConnectionId(workspaceId: string, requestedId?: string) {
    if (requestedId) {
      if (!mongoose.isValidObjectId(requestedId)) {
        throw new AppError("Salesforce connection not found for workspace", 404);
      }
      const connection = await SalesforceConnection.findOne({
        _id: requestedId,
        workspaceId,
        connectionStatus: { $ne: "revoked" },
      });
      if (!connection) {
        throw new AppError("Salesforce connection not found for workspace", 404);
      }
      return connection._id.toString();
    }
    const connection = await SalesforceConnection.findOne({
      workspaceId,
      connectionStatus: "active",
    }).sort({ lastConnectedAt: -1 });
    return connection?._id.toString();
  }

  async function snapshotFingerprint(workspaceId: string, salesforceConnectionId?: string) {
    if (!salesforceConnectionId) {
      return null;
    }
    const snapshots = await SalesforceMetadataSnapshot.find({
      workspaceId,
      salesforceConnectionId,
      status: { $in: ["completed", "failed_partial"] },
    })
      .sort({ snapshotKind: 1, version: -1 })
      .select("snapshotKind version status");
    const latest = new Map<string, { version: number; status: string }>();
    for (const snapshot of snapshots) {
      if (!latest.has(snapshot.snapshotKind)) {
        latest.set(snapshot.snapshotKind, {
          version: snapshot.version,
          status: snapshot.status,
        });
      }
    }
    return [...latest.entries()].map(([kind, value]) => ({ kind, ...value }));
  }

  async function startCodeGeneration(
    userId: string,
    workspaceId: string,
    projectId: string,
    input: StartCodeGenerationInput,
  ) {
    await loadProject(userId, workspaceId, projectId);
    const filter: Record<string, unknown> = {
      workspaceId,
      projectId,
      status: "approved",
    };
    if (input.designIds?.length) {
      const invalid = input.designIds.filter((id) => !mongoose.isValidObjectId(id));
      if (invalid.length > 0) {
        throw new AppError("Technical design not found", 404);
      }
      const requested = await ProjectTechnicalDesign.find({
        _id: { $in: input.designIds },
        workspaceId,
        projectId,
      });
      if (requested.length !== input.designIds.length) {
        throw new AppError("Technical design not found", 404);
      }
      for (const design of requested) {
        assertApprovedDesignStatus(design.status);
      }
      filter._id = { $in: input.designIds };
    }

    const designs = await ProjectTechnicalDesign.find(filter).sort({ storyId: 1 });
    if (designs.length === 0) {
      throw new AppError("Only approved technical designs can enter code generation", 400);
    }

    const salesforceConnectionId = await resolveSalesforceConnectionId(
      workspaceId,
      input.salesforceConnectionId,
    );
    const inventory = salesforceConnectionId
      ? await buildSalesforceComponentInventory({
          workspaceId: new mongoose.Types.ObjectId(workspaceId),
          salesforceConnectionId: new mongoose.Types.ObjectId(salesforceConnectionId),
        })
      : emptySalesforceComponentInventory();

    for (const design of designs) {
      const blockers = getCriticalDependencyBlockers(design.result, inventory);
      if (blockers.length > 0) {
        throw new AppError(blockers[0]!, 400);
      }
    }

    const sourceFingerprint = fingerprint({
      designs: designs.map((design) => ({
        id: design._id.toString(),
        updatedAt: design.updatedAt.toISOString(),
        version: design.version,
        components: design.result.components,
      })),
      salesforceConnectionId: salesforceConnectionId ?? null,
      snapshots: await snapshotFingerprint(workspaceId, salesforceConnectionId),
    });

    await failStaleCodeGenerationJobs({ workspaceId, projectId });
    const reusable = await ProjectCodeGenerationJob.findOne({
      workspaceId,
      projectId,
      sourceFingerprint,
      forceRegenerate: false,
      status: { $in: ["pending", "processing", "completed"] },
    }).sort({ createdAt: -1 });
    if (reusable) {
      return toPublicCodeGenerationJob(reusable);
    }

    const job = await ProjectCodeGenerationJob.create({
      workspaceId,
      projectId,
      createdBy: userId,
      status: "pending",
      sourceFingerprint,
      salesforceConnectionId,
      technicalDesignIds: designs.map((design) => design._id),
      forceRegenerate: false,
    });
    await queue.enqueue(job._id.toString());
    return toPublicCodeGenerationJob(job);
  }

  function designScope(field: string, designId?: string) {
    if (!designId) {
      return {};
    }
    if (!mongoose.isValidObjectId(designId)) {
      throw new AppError("Technical design not found", 404);
    }
    return { [field]: designId };
  }

  async function getCodeGeneration(
    userId: string,
    workspaceId: string,
    projectId: string,
    designId?: string,
  ) {
    await loadProject(userId, workspaceId, projectId);
    let job = await ProjectCodeGenerationJob.findOne({
      workspaceId,
      projectId,
      ...designScope("technicalDesignIds", designId),
    }).sort({
      createdAt: -1,
    });
    if (job && (job.status === "pending" || job.status === "processing")) {
      const { modifiedCount } = await failStaleCodeGenerationJobs({ workspaceId, projectId });
      if (modifiedCount > 0) job = await ProjectCodeGenerationJob.findById(job._id);
    }
    return job ? toPublicCodeGenerationJob(job) : null;
  }

  async function listArtifacts(userId: string, workspaceId: string, projectId: string) {
    await loadProject(userId, workspaceId, projectId);
    const artifacts = await ProjectGeneratedArtifact.find({ workspaceId, projectId }).sort({
      packagePath: 1,
    });
    return artifacts.map((item) => toPublicGeneratedArtifact(item));
  }

  async function getArtifact(
    userId: string,
    workspaceId: string,
    projectId: string,
    artifactId: string,
  ) {
    await loadProject(userId, workspaceId, projectId);
    if (!mongoose.isValidObjectId(artifactId)) {
      throw new AppError("Generated artifact not found", 404);
    }
    const artifact = await ProjectGeneratedArtifact.findOne({
      _id: artifactId,
      workspaceId,
      projectId,
    });
    if (!artifact) {
      throw new AppError("Generated artifact not found", 404);
    }
    const versions = await ProjectGeneratedArtifactVersion.find({
      workspaceId,
      artifactId: artifact._id,
    }).sort({ version: -1 });
    return {
      artifact: toPublicGeneratedArtifact(artifact, { includeSource: true }),
      versions: versions.map(toPublicArtifactVersion),
    };
  }

  async function updateArtifact(
    userId: string,
    workspaceId: string,
    projectId: string,
    artifactId: string,
    input: UpdateGeneratedArtifactInput,
  ) {
    await loadProject(userId, workspaceId, projectId);
    if (!mongoose.isValidObjectId(artifactId)) {
      throw new AppError("Generated artifact not found", 404);
    }
    const artifact = await ProjectGeneratedArtifact.findOne({
      _id: artifactId,
      workspaceId,
      projectId,
    });
    if (!artifact) {
      throw new AppError("Generated artifact not found", 404);
    }
    if (artifact.action === "reuse") {
      throw new AppError("Reused Salesforce components cannot be overwritten", 400);
    }
    if (input.content !== undefined) {
      artifact.content = input.content;
    }
    if (input.notes !== undefined) {
      artifact.notes = input.notes;
    }
    artifact.editedAt = new Date();
    await artifact.save();
    return toPublicGeneratedArtifact(artifact, { includeSource: true });
  }

  async function setArtifactStatus(
    userId: string,
    workspaceId: string,
    projectId: string,
    artifactId: string,
    status: "approved" | "rejected",
    reviewNote?: string,
  ) {
    await loadProject(userId, workspaceId, projectId);
    if (!mongoose.isValidObjectId(artifactId)) {
      throw new AppError("Generated artifact not found", 404);
    }
    const artifact = await ProjectGeneratedArtifact.findOne({
      _id: artifactId,
      workspaceId,
      projectId,
    });
    if (!artifact) {
      throw new AppError("Generated artifact not found", 404);
    }
    artifact.status = status;
    artifact.reviewNote = reviewNote;
    artifact.reviewedAt = new Date();
    artifact.reviewedBy = new mongoose.Types.ObjectId(userId);
    await artifact.save();
    return toPublicGeneratedArtifact(artifact, { includeSource: true });
  }

  async function regenerateArtifacts(
    userId: string,
    workspaceId: string,
    projectId: string,
    input: StartCodeGenerationInput,
  ) {
    await loadProject(userId, workspaceId, projectId);
    const designs = await ProjectTechnicalDesign.find({
      workspaceId,
      projectId,
      status: "approved",
      ...(input.designIds?.length ? { _id: { $in: input.designIds } } : {}),
    }).sort({ storyId: 1 });
    if (designs.length === 0) {
      throw new AppError("Only approved technical designs can enter code generation", 400);
    }
    const salesforceConnectionId = await resolveSalesforceConnectionId(
      workspaceId,
      input.salesforceConnectionId,
    );
    const job = await ProjectCodeGenerationJob.create({
      workspaceId,
      projectId,
      createdBy: userId,
      status: "pending",
      sourceFingerprint: fingerprint({
        designs: designs.map((design) => design._id.toString()),
        regenerateAt: new Date().toISOString(),
      }),
      salesforceConnectionId,
      technicalDesignIds: designs.map((design) => design._id),
      forceRegenerate: true,
    });
    await queue.enqueue(job._id.toString());
    return toPublicCodeGenerationJob(job);
  }

  async function downloadZip(
    userId: string,
    workspaceId: string,
    projectId: string,
    designId?: string,
  ) {
    await loadProject(userId, workspaceId, projectId);
    const artifacts = deployableFiles(
      await ProjectGeneratedArtifact.find({
        workspaceId,
        projectId,
        ...designScope("technicalDesignId", designId),
        action: { $in: ["create", "propose_change"] },
      }).sort({ packagePath: 1 }),
    );
    if (artifacts.length === 0) {
      throw new AppError("No generated Salesforce artifacts are available to download", 404);
    }
    const apiVersion = deps.env.SALESFORCE_API_VERSION;
    const packageXml = buildPackageXml(artifacts, apiVersion);
    const zip = createStoreZip([
      { path: "manifest/package.xml", content: packageXml },
      {
        path: "sfdx-project.json",
        content: `${JSON.stringify(
          { packageDirectories: [{ path: "force-app", default: true }], sourceApiVersion: apiVersion },
          null,
          2,
        )}\n`,
      },
      ...artifacts.map((item) => ({
        path: item.packagePath,
        content: item.content,
      })),
    ]);
    return {
      fileName: `highrev-${projectId.slice(-8)}-salesforce.zip`,
      mimeType: "application/zip",
      body: zip,
    };
  }

  return {
    startCodeGeneration,
    getCodeGeneration,
    listArtifacts,
    getArtifact,
    updateArtifact,
    setArtifactStatus,
    regenerateArtifacts,
    downloadZip,
  };
}
