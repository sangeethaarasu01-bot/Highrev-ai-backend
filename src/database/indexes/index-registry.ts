import { Session } from "../../modules/auth/session.model.js";
import { WorkspaceMembership } from "../../modules/memberships/membership.model.js";
import { User } from "../../modules/users/user.model.js";
import { Workspace } from "../../modules/workspaces/workspace.model.js";
import { WorkspaceInvitation } from "../../modules/workspaces/workspace-invitation.model.js";
import { MigrationRecord } from "../migrations/migration-record.model.js";
import { SalesforceConnection } from "../../modules/salesforce/salesforce-connection.model.js";
import { SalesforceOAuthState } from "../../modules/salesforce/salesforce-oauth-state.model.js";
import { MetadataExtractionJob } from "../../modules/salesforce/metadata/models/metadata-extraction-job.model.js";
import { SalesforceMetadataSnapshot } from "../../modules/salesforce/metadata/models/salesforce-metadata-snapshot.model.js";
import { SalesforceObjectMetadata } from "../../modules/salesforce/metadata/models/salesforce-object-metadata.model.js";
import { SalesforceFieldMetadata } from "../../modules/salesforce/metadata/models/salesforce-field-metadata.model.js";
import { SalesforceRelationshipMetadata } from "../../modules/salesforce/metadata/models/salesforce-relationship-metadata.model.js";
import { SalesforceApexClassMetadata } from "../../modules/salesforce/metadata/models/salesforce-apex-class-metadata.model.js";
import { SalesforceApexTriggerMetadata } from "../../modules/salesforce/metadata/models/salesforce-apex-trigger-metadata.model.js";
import { SalesforceApexSourceCode } from "../../modules/salesforce/metadata/models/salesforce-apex-source-code.model.js";
import { SalesforceFlowMetadata } from "../../modules/salesforce/metadata/models/salesforce-flow-metadata.model.js";
import { SalesforceFlowVersionMetadata } from "../../modules/salesforce/metadata/models/salesforce-flow-version-metadata.model.js";
import { SalesforceFlowElementMetadata } from "../../modules/salesforce/metadata/models/salesforce-flow-element-metadata.model.js";
import { SalesforceFlowConnectionMetadata } from "../../modules/salesforce/metadata/models/salesforce-flow-connection-metadata.model.js";
import { SalesforceProfileMetadata } from "../../modules/salesforce/metadata/models/salesforce-profile-metadata.model.js";
import { SalesforcePermissionSetMetadata } from "../../modules/salesforce/metadata/models/salesforce-permission-set-metadata.model.js";
import { SalesforcePermissionSetGroupMetadata } from "../../modules/salesforce/metadata/models/salesforce-permission-set-group-metadata.model.js";
import { SalesforceObjectPermissionMetadata } from "../../modules/salesforce/metadata/models/salesforce-object-permission-metadata.model.js";
import { SalesforceFieldPermissionMetadata } from "../../modules/salesforce/metadata/models/salesforce-field-permission-metadata.model.js";
import { SalesforceSystemPermissionMetadata } from "../../modules/salesforce/metadata/models/salesforce-system-permission-metadata.model.js";
import { SalesforceComponentAccessMetadata } from "../../modules/salesforce/metadata/models/salesforce-component-access-metadata.model.js";

export function getRegisteredModels() {
  return [
    User,
    Session,
    Workspace,
    WorkspaceInvitation,
    WorkspaceMembership,
    MigrationRecord,
    SalesforceConnection,
    SalesforceOAuthState,
    MetadataExtractionJob,
    SalesforceMetadataSnapshot,
    SalesforceObjectMetadata,
    SalesforceFieldMetadata,
    SalesforceRelationshipMetadata,
    SalesforceApexClassMetadata,
    SalesforceApexTriggerMetadata,
    SalesforceApexSourceCode,
    SalesforceFlowMetadata,
    SalesforceFlowVersionMetadata,
    SalesforceFlowElementMetadata,
    SalesforceFlowConnectionMetadata,
    SalesforceProfileMetadata,
    SalesforcePermissionSetMetadata,
    SalesforcePermissionSetGroupMetadata,
    SalesforceObjectPermissionMetadata,
    SalesforceFieldPermissionMetadata,
    SalesforceSystemPermissionMetadata,
    SalesforceComponentAccessMetadata,
  ];
}

export type RegisteredModel = ReturnType<typeof getRegisteredModels>[number];