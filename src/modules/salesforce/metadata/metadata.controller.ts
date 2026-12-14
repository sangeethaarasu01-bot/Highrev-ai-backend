import type { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../../utils/api-response.js";
import {
  metadataExtractBodySchema,
  metadataObjectsQuerySchema,
  metadataPaginationQuerySchema,
  metadataRelationshipsQuerySchema,
  metadataObjectArtifactsQuerySchema,
  metadataObjectFieldsQuerySchema,
  metadataWorkspaceQuerySchema,
} from "./metadata.validation.js";
import type { createMetadataExtractionService } from "./metadata-extraction.service.js";

export function createMetadataController(
  service: ReturnType<typeof createMetadataExtractionService>,
) {
  return {
    extract: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const body = metadataExtractBodySchema.parse(req.body);
        const job = await service.startExtraction(req.authUserId, body);
        sendSuccess(res, { job }, {
          message: "Metadata extraction job queued",
          status: 202,
        });
      } catch (error) {
        next(error);
      }
    },

    listJobs: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = metadataWorkspaceQuerySchema
          .merge(metadataPaginationQuerySchema)
          .parse(req.query);
        const result = await service.listJobs(
          req.authUserId,
          query.workspaceId,
          query.salesforceConnectionId,
          query.page,
          query.limit,
        );
        sendSuccess(res, result, { message: "Metadata extraction jobs retrieved" });
      } catch (error) {
        next(error);
      }
    },

    getJob: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = metadataWorkspaceQuerySchema.parse(req.query).workspaceId;
        const jobId = normalizeParam(req.params.jobId);
        if (!jobId) {
          throw new Error("Missing job id");
        }
        const job = await service.getJob(req.authUserId, workspaceId, jobId);
        sendSuccess(res, { job }, { message: "Metadata extraction job retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listSnapshots: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = metadataWorkspaceQuerySchema
          .merge(metadataPaginationQuerySchema)
          .parse(req.query);
        const result = await service.listSnapshots(
          req.authUserId,
          query.workspaceId,
          query.salesforceConnectionId,
          query.page,
          query.limit,
        );
        sendSuccess(res, result, { message: "Metadata snapshots retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listObjects: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = metadataObjectsQuerySchema.parse(req.query);
        const result = await service.listObjects(req.authUserId, query);
        sendSuccess(res, result, { message: "Salesforce object metadata retrieved" });
      } catch (error) {
        next(error);
      }
    },

    getObject: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const workspaceId = metadataWorkspaceQuerySchema.parse(req.query).workspaceId;
        const objectId = normalizeParam(req.params.objectId);
        if (!objectId) {
          throw new Error("Missing object id");
        }
        const object = await service.getObject(req.authUserId, workspaceId, objectId);
        sendSuccess(res, { object }, { message: "Salesforce object metadata retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listObjectFields: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const fieldsQuery = metadataObjectFieldsQuerySchema.parse(req.query);
        const objectId = normalizeParam(req.params.objectId);
        if (!objectId) {
          throw new Error("Missing object id");
        }
        const result = await service.listObjectFields(
          req.authUserId,
          fieldsQuery.workspaceId,
          objectId,
          {
            page: fieldsQuery.page,
            limit: fieldsQuery.limit,
            search: fieldsQuery.search,
            dataType: fieldsQuery.dataType,
          },
        );
        sendSuccess(res, result, { message: "Salesforce field metadata retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listRelationships: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = metadataRelationshipsQuerySchema.parse(req.query);
        const result = await service.listRelationships(req.authUserId, query);
        sendSuccess(res, result, { message: "Salesforce relationship metadata retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listValidationRules: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = metadataObjectArtifactsQuerySchema.parse(req.query);
        const result = await service.listValidationRules(req.authUserId, query);
        sendSuccess(res, result, { message: "Validation rule metadata retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listRecordTypes: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = metadataObjectArtifactsQuerySchema.parse(req.query);
        const result = await service.listRecordTypes(req.authUserId, query);
        sendSuccess(res, result, { message: "Record type metadata retrieved" });
      } catch (error) {
        next(error);
      }
    },

    listPageLayouts: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const query = metadataObjectArtifactsQuerySchema.parse(req.query);
        const result = await service.listPageLayouts(req.authUserId, query);
        sendSuccess(res, result, { message: "Page layout metadata retrieved" });
      } catch (error) {
        next(error);
      }
    },
  };
}

function normalizeParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}