import { z } from "zod";

const objectIdSchema = z.string().min(1);

export const metadataExtractBodySchema = z.object({
  workspaceId: objectIdSchema,
  salesforceConnectionId: objectIdSchema,
  retryFailedJobId: objectIdSchema.optional(),
});

export const metadataWorkspaceQuerySchema = z.object({
  workspaceId: objectIdSchema,
  salesforceConnectionId: objectIdSchema.optional(),
  snapshotId: objectIdSchema.optional(),
});

export const metadataPaginationQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const metadataObjectsQuerySchema = metadataWorkspaceQuerySchema.merge(
  metadataPaginationQuerySchema,
).extend({
  custom: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === "true")),
  apiName: z.string().min(1).optional(),
  search: z.string().min(1).optional(),
});

export const metadataObjectFieldsQuerySchema = metadataWorkspaceQuerySchema.merge(
  metadataPaginationQuerySchema,
).extend({
  search: z.string().min(1).optional(),
  dataType: z.string().min(1).optional(),
});

export const metadataRelationshipsQuerySchema = metadataWorkspaceQuerySchema
  .merge(metadataPaginationQuerySchema)
  .extend({
    relationshipType: z
      .enum(["lookup", "master_detail", "child_relationship"])
      .optional(),
    sourceObject: z.string().min(1).optional(),
  });

export const metadataObjectArtifactsQuerySchema = metadataWorkspaceQuerySchema
  .merge(metadataPaginationQuerySchema)
  .extend({
    objectApiName: z.string().min(1).optional(),
    apiName: z.string().min(1).optional(),
  });

export const metadataObjectFieldsParamsSchema = z.object({
  objectId: objectIdSchema,
});