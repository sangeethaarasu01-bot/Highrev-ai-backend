import { z } from "zod";
import {
  metadataExtractBodySchema,
  metadataPaginationQuerySchema,
  metadataWorkspaceQuerySchema,
} from "./metadata.validation.js";

export const securityExtractBodySchema = metadataExtractBodySchema;

export const securityParentFilterSchema = z.object({
  parentKind: z.enum(["profile", "permission_set"]).optional(),
  parentId: z.string().min(1).optional(),
});

export const securityListProfilesQuerySchema = metadataWorkspaceQuerySchema
  .merge(metadataPaginationQuerySchema)
  .extend({
    name: z.string().min(1).optional(),
  });

export const securityListPermissionSetsQuerySchema = metadataWorkspaceQuerySchema
  .merge(metadataPaginationQuerySchema)
  .extend({
    name: z.string().min(1).optional(),
    namespacePrefix: z.string().min(1).optional(),
    permissionSetType: z.string().min(1).optional(),
  });

export const securityListGroupsQuerySchema = metadataWorkspaceQuerySchema
  .merge(metadataPaginationQuerySchema)
  .extend({
    name: z.string().min(1).optional(),
    status: z.string().min(1).optional(),
  });

export const securityGrantedPermissionsQuerySchema = metadataWorkspaceQuerySchema
  .merge(metadataPaginationQuerySchema)
  .merge(securityParentFilterSchema)
  .extend({
    objectApiName: z.string().min(1).optional(),
    permissionApiName: z.string().min(1).optional(),
    componentType: z
      .enum(["apex_class", "visualforce_page", "lightning_component", "other"])
      .optional(),
  });