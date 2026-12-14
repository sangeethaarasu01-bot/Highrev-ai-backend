import type { FilterQuery } from "mongoose";
import { assertActiveWorkspaceMembership } from "../../database/tenant/tenant-access.js";
import { AppError } from "../../middleware/error-handler.js";
import { SalesforceConnection } from "../salesforce/salesforce-connection.model.js";
import { OrganizationAnalysisFinding } from "./models/organization-analysis-finding.model.js";
import { OrganizationAnalysisJob } from "./models/organization-analysis-job.model.js";
import {
  toPublicAnalysisFinding,
  toPublicAnalysisJob,
} from "./organization-analysis.mapper.js";
import type { AnalysisCategory, AnalysisSeverity } from "./organization-analysis.types.js";
import { createInProcessMetadataQueue } from "../salesforce/metadata/metadata-queue.js";
import type { OrganizationAnalysisProcessorDeps } from "./organization-analysis.processor.js";
import { createOrganizationAnalysisProcessor } from "./organization-analysis.processor.js";

export type OrganizationAnalysisServiceDeps = OrganizationAnalysisProcessorDeps;

function parsePagination(page: number, limit: number) {
  return { skip: (page - 1) * limit, limit };
}

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function createOrganizationAnalysisService(deps: OrganizationAnalysisServiceDeps) {
  const processor = createOrganizationAnalysisProcessor(deps);
  const queue = createInProcessMetadataQueue(processor);

  async function assertConnectionInWorkspace(
    workspaceId: string,
    salesforceConnectionId: string,
  ): Promise<void> {
    const exists = await SalesforceConnection.exists({
      _id: salesforceConnectionId,
      workspaceId,
      connectionStatus: { $ne: "revoked" },
    });
    if (!exists) {
      throw new AppError("Salesforce connection not found for workspace", 404);
    }
  }

  async function startAnalysis(
    userId: string,
    input: { workspaceId: string; salesforceConnectionId: string },
  ) {
    await assertActiveWorkspaceMembership(userId, input.workspaceId);
    await assertConnectionInWorkspace(
      input.workspaceId,
      input.salesforceConnectionId,
    );

    const active = await OrganizationAnalysisJob.findOne({
      workspaceId: input.workspaceId,
      salesforceConnectionId: input.salesforceConnectionId,
      status: { $in: ["pending", "processing"] },
    });
    if (active) {
      return toPublicAnalysisJob(active);
    }

    const job = await OrganizationAnalysisJob.create({
      workspaceId: input.workspaceId,
      salesforceConnectionId: input.salesforceConnectionId,
      createdBy: userId,
      status: "pending",
    });

    await queue.enqueue(job._id.toString());
    return toPublicAnalysisJob(job);
  }

  async function listJobs(
    userId: string,
    query: {
      workspaceId: string;
      salesforceConnectionId?: string;
      page: number;
      limit: number;
    },
  ) {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof OrganizationAnalysisJob> = {
      workspaceId: query.workspaceId,
    };
    if (query.salesforceConnectionId) {
      filter.salesforceConnectionId = query.salesforceConnectionId;
    }

    const [jobs, total] = await Promise.all([
      OrganizationAnalysisJob.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      OrganizationAnalysisJob.countDocuments(filter),
    ]);

    return {
      jobs: jobs.map(toPublicAnalysisJob),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function getJob(userId: string, workspaceId: string, jobId: string) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const job = await OrganizationAnalysisJob.findOne({ _id: jobId, workspaceId });
    if (!job) {
      throw new AppError("Organization analysis job not found", 404);
    }
    return toPublicAnalysisJob(job);
  }

  async function listFindings(
    userId: string,
    jobId: string,
    query: {
      workspaceId: string;
      severity?: AnalysisSeverity;
      category?: AnalysisCategory;
      search?: string;
      page: number;
      limit: number;
    },
  ) {
    await assertActiveWorkspaceMembership(userId, query.workspaceId);
    const job = await OrganizationAnalysisJob.findOne({
      _id: jobId,
      workspaceId: query.workspaceId,
    });
    if (!job) {
      throw new AppError("Organization analysis job not found", 404);
    }

    const { skip, limit } = parsePagination(query.page, query.limit);
    const filter: FilterQuery<typeof OrganizationAnalysisFinding> = {
      workspaceId: query.workspaceId,
      analysisJobId: job._id,
    };
    if (query.severity) {
      filter.severity = query.severity;
    }
    if (query.category) {
      filter.category = query.category;
    }
    if (query.search?.trim()) {
      const regex = new RegExp(escapeRegexLiteral(query.search.trim()), "i");
      filter.$or = [
        { title: regex },
        { description: regex },
        { componentApiName: regex },
        { affectedComponent: regex },
      ];
    }

    const [findings, total] = await Promise.all([
      OrganizationAnalysisFinding.find(filter)
        .sort({ severityRank: 1, createdAt: -1 })
        .skip(skip)
        .limit(limit),
      OrganizationAnalysisFinding.countDocuments(filter),
    ]);

    return {
      job: toPublicAnalysisJob(job),
      findings: findings.map(toPublicAnalysisFinding),
      pagination: {
        page: query.page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async function getFinding(
    userId: string,
    workspaceId: string,
    findingId: string,
  ) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    const finding = await OrganizationAnalysisFinding.findOne({
      _id: findingId,
      workspaceId,
    });
    if (!finding) {
      throw new AppError("Analysis finding not found", 404);
    }
    return toPublicAnalysisFinding(finding);
  }

  return {
    startAnalysis,
    listJobs,
    getJob,
    listFindings,
    getFinding,
  };
}