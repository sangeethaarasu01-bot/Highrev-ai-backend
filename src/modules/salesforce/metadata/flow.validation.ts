import { z } from "zod";
import {
  metadataExtractBodySchema,
  metadataPaginationQuerySchema,
  metadataWorkspaceQuerySchema,
} from "./metadata.validation.js";

export const flowExtractBodySchema = metadataExtractBodySchema;

export const flowListQuerySchema = metadataWorkspaceQuerySchema
  .merge(metadataPaginationQuerySchema)
  .extend({
    name: z.string().min(1).optional(),
    processType: z.string().min(1).optional(),
    status: z.string().min(1).optional(),
    namespacePrefix: z.string().min(1).optional(),
  });

export const flowChildListQuerySchema = metadataWorkspaceQuerySchema
  .merge(metadataPaginationQuerySchema)
  .extend({
    versionId: z.string().min(1).optional(),
  });

export { metadataWorkspaceQuerySchema };