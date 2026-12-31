import { Session } from "../../modules/auth/session.model.js";
import { PasswordReset } from "../../modules/auth/password-reset.model.js";
import { EmailVerification } from "../../modules/auth/email-verification.model.js";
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
import { SalesforceValidationRuleMetadata } from "../../modules/salesforce/metadata/models/salesforce-validation-rule-metadata.model.js";
import { SalesforceRecordTypeMetadata } from "../../modules/salesforce/metadata/models/salesforce-record-type-metadata.model.js";
import { SalesforcePageLayoutMetadata } from "../../modules/salesforce/metadata/models/salesforce-page-layout-metadata.model.js";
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
import { SalesforceLwcBundleMetadata } from "../../modules/salesforce/metadata/models/salesforce-lwc-bundle-metadata.model.js";
import { SalesforceLwcResourceMetadata } from "../../modules/salesforce/metadata/models/salesforce-lwc-resource-metadata.model.js";
import { OrganizationAnalysisJob } from "../../modules/organization-analysis/models/organization-analysis-job.model.js";
import { OrganizationAnalysisFinding } from "../../modules/organization-analysis/models/organization-analysis-finding.model.js";
import { Project } from "../../modules/projects/project.model.js";
import { Task } from "../../modules/tasks/task.model.js";
import { TestSuite } from "../../modules/test-suites/test-suite.model.js";
import { ProjectDocumentExtraction } from "../../modules/project-analysis/models/project-document-extraction.model.js";
import { ProjectRequirementAnalysis } from "../../modules/project-analysis/models/project-requirement-analysis.model.js";
import { ProjectStoryGeneration } from "../../modules/project-analysis/models/project-story-generation.model.js";
import { StoryWorkspace } from "../../modules/story-workspace/story-workspace.model.js";
import { ProjectUserStory } from "../../modules/project-analysis/models/project-user-story.model.js";
import { ProjectTechnicalDesignJob } from "../../modules/project-analysis/models/project-technical-design-job.model.js";
import { ProjectTechnicalDesign } from "../../modules/project-analysis/models/project-technical-design.model.js";
import { ProjectTechnicalDesignVersion } from "../../modules/project-analysis/models/project-technical-design-version.model.js";
import { ProjectCodeGenerationJob } from "../../modules/code-generation/models/project-code-generation-job.model.js";
import { ProjectGeneratedArtifact } from "../../modules/code-generation/models/project-generated-artifact.model.js";
import { ProjectGeneratedArtifactVersion } from "../../modules/code-generation/models/project-generated-artifact-version.model.js";

export function getRegisteredModels() {
  return [
    User,
    Session,
    PasswordReset,
    EmailVerification,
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
    SalesforceValidationRuleMetadata,
    SalesforceRecordTypeMetadata,
    SalesforcePageLayoutMetadata,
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
    SalesforceLwcBundleMetadata,
    SalesforceLwcResourceMetadata,
    OrganizationAnalysisJob,
    OrganizationAnalysisFinding,
    Project,
    Task,
    TestSuite,
    ProjectDocumentExtraction,
    ProjectRequirementAnalysis,
    ProjectStoryGeneration,
    ProjectUserStory,
    StoryWorkspace,
    ProjectTechnicalDesignJob,
    ProjectTechnicalDesign,
    ProjectTechnicalDesignVersion,
    ProjectCodeGenerationJob,
    ProjectGeneratedArtifact,
    ProjectGeneratedArtifactVersion,
  ];
}

export type RegisteredModel = ReturnType<typeof getRegisteredModels>[number];