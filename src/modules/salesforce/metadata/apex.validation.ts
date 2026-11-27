import { z } from "zod";
import {
  metadataExtractBodySchema,
  metadataPaginationQuerySchema,
  metadataWorkspaceQuerySchema,
} from "./metadata.validation.js";

export const apexExtractBodySchema = metadataExtractBodySchema;

export const apexListClassesQuerySchema = metadataWorkspaceQuerySchema
  .merge(metadataPaginationQuerySchema)
  .extend({
    name: z.string().min(1).optional(),
    namespacePrefix: z.string().min(1).optional(),
  });

export const apexListTriggersQuerySchema = metadataWorkspaceQuerySchema
  .merge(metadataPaginationQuerySchema)
  .extend({
    name: z.string().min(1).optional(),
    namespacePrefix: z.string().min(1).optional(),
    relatedObject: z.string().min(1).optional(),
  });

export { metadataWorkspaceQuerySchema };