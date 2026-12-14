import { z } from "zod";
import {
  metadataExtractBodySchema,
  metadataPaginationQuerySchema,
  metadataWorkspaceQuerySchema,
} from "./metadata.validation.js";

export const lwcExtractBodySchema = metadataExtractBodySchema;

export const lwcListBundlesQuerySchema = metadataWorkspaceQuerySchema
  .merge(metadataPaginationQuerySchema)
  .extend({
    developerName: z.string().min(1).optional(),
    namespacePrefix: z.string().min(1).optional(),
  });

export const lwcListResourcesQuerySchema = metadataWorkspaceQuerySchema
  .merge(metadataPaginationQuerySchema)
  .extend({
    bundleSalesforceId: z.string().min(1).optional(),
    filePath: z.string().min(1).optional(),
  });