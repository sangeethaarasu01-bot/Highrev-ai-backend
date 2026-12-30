/**
 * Reads live Mongoose schemas and writes HighRev_Database_Documentation.xlsx.
 * Does not connect to MongoDB and does not modify application schemas.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";
import type { Model, Schema } from "mongoose";
import { User } from "../src/modules/users/user.model.js";
import { Session } from "../src/modules/auth/session.model.js";
import { PasswordReset } from "../src/modules/auth/password-reset.model.js";
import { EmailVerification } from "../src/modules/auth/email-verification.model.js";
import { GoogleOAuthState } from "../src/modules/auth/google-oauth-state.model.js";
import { Workspace } from "../src/modules/workspaces/workspace.model.js";
import { WorkspaceInvitation } from "../src/modules/workspaces/workspace-invitation.model.js";
import { WorkspaceMembership } from "../src/modules/memberships/membership.model.js";
import { MigrationRecord } from "../src/database/migrations/migration-record.model.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { SalesforceOAuthState } from "../src/modules/salesforce/salesforce-oauth-state.model.js";
import { MetadataExtractionJob } from "../src/modules/salesforce/metadata/models/metadata-extraction-job.model.js";
import { SalesforceMetadataSnapshot } from "../src/modules/salesforce/metadata/models/salesforce-metadata-snapshot.model.js";
import { SalesforceObjectMetadata } from "../src/modules/salesforce/metadata/models/salesforce-object-metadata.model.js";
import { SalesforceFieldMetadata } from "../src/modules/salesforce/metadata/models/salesforce-field-metadata.model.js";
import { SalesforceRelationshipMetadata } from "../src/modules/salesforce/metadata/models/salesforce-relationship-metadata.model.js";
import { SalesforceValidationRuleMetadata } from "../src/modules/salesforce/metadata/models/salesforce-validation-rule-metadata.model.js";
import { SalesforceRecordTypeMetadata } from "../src/modules/salesforce/metadata/models/salesforce-record-type-metadata.model.js";
import { SalesforcePageLayoutMetadata } from "../src/modules/salesforce/metadata/models/salesforce-page-layout-metadata.model.js";
import { SalesforceApexClassMetadata } from "../src/modules/salesforce/metadata/models/salesforce-apex-class-metadata.model.js";
import { SalesforceApexTriggerMetadata } from "../src/modules/salesforce/metadata/models/salesforce-apex-trigger-metadata.model.js";
import { SalesforceApexSourceCode } from "../src/modules/salesforce/metadata/models/salesforce-apex-source-code.model.js";
import { SalesforceFlowMetadata } from "../src/modules/salesforce/metadata/models/salesforce-flow-metadata.model.js";
import { SalesforceFlowVersionMetadata } from "../src/modules/salesforce/metadata/models/salesforce-flow-version-metadata.model.js";
import { SalesforceFlowElementMetadata } from "../src/modules/salesforce/metadata/models/salesforce-flow-element-metadata.model.js";
import { SalesforceFlowConnectionMetadata } from "../src/modules/salesforce/metadata/models/salesforce-flow-connection-metadata.model.js";
import { SalesforceProfileMetadata } from "../src/modules/salesforce/metadata/models/salesforce-profile-metadata.model.js";
import { SalesforcePermissionSetMetadata } from "../src/modules/salesforce/metadata/models/salesforce-permission-set-metadata.model.js";
import { SalesforcePermissionSetGroupMetadata } from "../src/modules/salesforce/metadata/models/salesforce-permission-set-group-metadata.model.js";
import { SalesforceObjectPermissionMetadata } from "../src/modules/salesforce/metadata/models/salesforce-object-permission-metadata.model.js";
import { SalesforceFieldPermissionMetadata } from "../src/modules/salesforce/metadata/models/salesforce-field-permission-metadata.model.js";
import { SalesforceSystemPermissionMetadata } from "../src/modules/salesforce/metadata/models/salesforce-system-permission-metadata.model.js";
import { SalesforceComponentAccessMetadata } from "../src/modules/salesforce/metadata/models/salesforce-component-access-metadata.model.js";
import { SalesforceLwcBundleMetadata } from "../src/modules/salesforce/metadata/models/salesforce-lwc-bundle-metadata.model.js";
import { SalesforceLwcResourceMetadata } from "../src/modules/salesforce/metadata/models/salesforce-lwc-resource-metadata.model.js";
import { OrganizationAnalysisJob } from "../src/modules/organization-analysis/models/organization-analysis-job.model.js";
import { OrganizationAnalysisFinding } from "../src/modules/organization-analysis/models/organization-analysis-finding.model.js";
import { Project } from "../src/modules/projects/project.model.js";
import { ProjectDocumentExtraction } from "../src/modules/project-analysis/models/project-document-extraction.model.js";
import { ProjectRequirementAnalysis } from "../src/modules/project-analysis/models/project-requirement-analysis.model.js";
import { ProjectStoryGeneration } from "../src/modules/project-analysis/models/project-story-generation.model.js";
import { ProjectUserStory } from "../src/modules/project-analysis/models/project-user-story.model.js";
import { ProjectTechnicalDesignJob } from "../src/modules/project-analysis/models/project-technical-design-job.model.js";
import { ProjectTechnicalDesign } from "../src/modules/project-analysis/models/project-technical-design.model.js";
import { ProjectTechnicalDesignVersion } from "../src/modules/project-analysis/models/project-technical-design-version.model.js";
import { ProjectCodeGenerationJob } from "../src/modules/code-generation/models/project-code-generation-job.model.js";
import { ProjectGeneratedArtifact } from "../src/modules/code-generation/models/project-generated-artifact.model.js";
import { ProjectGeneratedArtifactVersion } from "../src/modules/code-generation/models/project-generated-artifact-version.model.js";
import { getRegisteredModels } from "../src/database/indexes/index-registry.js";

type AnyModel = Model<any>;

type FieldRow = {
  collectionName: string;
  modelName: string;
  fieldName: string;
  dataType: string;
  dataStructure: string;
  required: "Yes" | "No";
  unique: "Yes" | "No";
  defaultValue: string;
  enumValues: string;
  referenceCollection: string;
  arrayItemType: string;
  validation: string;
  description: string;
};

type RelationshipRow = {
  sourceCollection: string;
  sourceField: string;
  referenceCollection: string;
  referenceField: string;
  relationshipType: string;
  description: string;
};

type IndexRow = {
  collectionName: string;
  indexName: string;
  indexedFields: string;
  indexType: string;
  unique: string;
  sparse: string;
  ttl: string;
  partialFilter: string;
  purpose: string;
};

type EnumRow = {
  collectionName: string;
  fieldName: string;
  enumName: string;
  allowedValues: string;
  defaultValue: string;
  description: string;
};

const MODULES = [
  "Authentication & User Management",
  "Workspace Management",
  "Salesforce Organization Connection",
  "Salesforce Metadata Extraction",
  "Organization Explorer",
  "Relationship & Dependency Mapping",
  "AI Organization Analysis",
  "Project Management",
  "BRD & Document Management",
  "User Stories & Technical Documentation",
  "AI Code Generation",
  "Code Validation & Deployment",
  "Tasks & Activities",
  "Audit Logs & System Management",
] as const;

const MODEL_CATALOG: Record<
  string,
  { module: (typeof MODULES)[number]; description: string; sourceFile: string }
> = {
  User: {
    module: "Authentication & User Management",
    description: "Application user accounts, credentials, and email verification state.",
    sourceFile: "backend/src/modules/users/user.model.ts",
  },
  Session: {
    module: "Authentication & User Management",
    description: "Cookie session records keyed by hashed session token.",
    sourceFile: "backend/src/modules/auth/session.model.ts",
  },
  PasswordReset: {
    module: "Authentication & User Management",
    description: "Hashed password-reset tokens with TTL expiry.",
    sourceFile: "backend/src/modules/auth/password-reset.model.ts",
  },
  EmailVerification: {
    module: "Authentication & User Management",
    description: "Hashed email verification tokens for signup and email change.",
    sourceFile: "backend/src/modules/auth/email-verification.model.ts",
  },
  GoogleOAuthState: {
    module: "Authentication & User Management",
    description: "Short-lived Google OAuth CSRF state. Implemented in code; not listed in index-registry.ts.",
    sourceFile: "backend/src/modules/auth/google-oauth-state.model.ts",
  },
  Workspace: {
    module: "Workspace Management",
    description: "Tenant workspaces that isolate users, Salesforce orgs, and projects.",
    sourceFile: "backend/src/modules/workspaces/workspace.model.ts",
  },
  WorkspaceInvitation: {
    module: "Workspace Management",
    description: "Pending and historical workspace invitations.",
    sourceFile: "backend/src/modules/workspaces/workspace-invitation.model.ts",
  },
  WorkspaceMembership: {
    module: "Workspace Management",
    description: "User-to-workspace membership, role, and status.",
    sourceFile: "backend/src/modules/memberships/membership.model.ts",
  },
  SalesforceConnection: {
    module: "Salesforce Organization Connection",
    description: "Connected Salesforce organization OAuth credentials and connection status.",
    sourceFile: "backend/src/modules/salesforce/salesforce-connection.model.ts",
  },
  SalesforceOAuthState: {
    module: "Salesforce Organization Connection",
    description: "Short-lived Salesforce OAuth CSRF/PKCE state with TTL expiry.",
    sourceFile: "backend/src/modules/salesforce/salesforce-oauth-state.model.ts",
  },
  MetadataExtractionJob: {
    module: "Salesforce Metadata Extraction",
    description: "Async jobs that extract Salesforce metadata into snapshots.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/metadata-extraction-job.model.ts",
  },
  SalesforceMetadataSnapshot: {
    module: "Salesforce Metadata Extraction",
    description: "Versioned extraction snapshot headers and coverage counters.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-metadata-snapshot.model.ts",
  },
  SalesforceObjectMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted Salesforce sObject definitions for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-object-metadata.model.ts",
  },
  SalesforceFieldMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted Salesforce field definitions for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-field-metadata.model.ts",
  },
  SalesforceRelationshipMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted lookup/master-detail relationships. Also used by relationship mapping.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-relationship-metadata.model.ts",
  },
  SalesforceValidationRuleMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted validation rules for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-validation-rule-metadata.model.ts",
  },
  SalesforceRecordTypeMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted record types for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-record-type-metadata.model.ts",
  },
  SalesforcePageLayoutMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted page layouts for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-page-layout-metadata.model.ts",
  },
  SalesforceApexClassMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted Apex class metadata for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-apex-class-metadata.model.ts",
  },
  SalesforceApexTriggerMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted Apex trigger metadata for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-apex-trigger-metadata.model.ts",
  },
  SalesforceApexSourceCode: {
    module: "Salesforce Metadata Extraction",
    description: "Stored Apex/flow source bodies (body is select:false).",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-apex-source-code.model.ts",
  },
  SalesforceFlowMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted Flow definitions for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-flow-metadata.model.ts",
  },
  SalesforceFlowVersionMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted Flow versions for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-flow-version-metadata.model.ts",
  },
  SalesforceFlowElementMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted Flow elements for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-flow-element-metadata.model.ts",
  },
  SalesforceFlowConnectionMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted Flow connectors for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-flow-connection-metadata.model.ts",
  },
  SalesforceProfileMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted Profile metadata for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-profile-metadata.model.ts",
  },
  SalesforcePermissionSetMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted Permission Set metadata for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-permission-set-metadata.model.ts",
  },
  SalesforcePermissionSetGroupMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted Permission Set Group metadata for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-permission-set-group-metadata.model.ts",
  },
  SalesforceObjectPermissionMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted object CRUD permissions for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-object-permission-metadata.model.ts",
  },
  SalesforceFieldPermissionMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted field-level security for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-field-permission-metadata.model.ts",
  },
  SalesforceSystemPermissionMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted system permissions for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-system-permission-metadata.model.ts",
  },
  SalesforceComponentAccessMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted Apex/page/application access grants for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-component-access-metadata.model.ts",
  },
  SalesforceLwcBundleMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted LWC bundle metadata for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-lwc-bundle-metadata.model.ts",
  },
  SalesforceLwcResourceMetadata: {
    module: "Salesforce Metadata Extraction",
    description: "Extracted LWC resource files for a snapshot.",
    sourceFile: "backend/src/modules/salesforce/metadata/models/salesforce-lwc-resource-metadata.model.ts",
  },
  OrganizationAnalysisJob: {
    module: "AI Organization Analysis",
    description: "AI organization analysis jobs and summary outputs.",
    sourceFile: "backend/src/modules/organization-analysis/models/organization-analysis-job.model.ts",
  },
  OrganizationAnalysisFinding: {
    module: "AI Organization Analysis",
    description: "Individual AI findings produced by an organization analysis job.",
    sourceFile: "backend/src/modules/organization-analysis/models/organization-analysis-finding.model.ts",
  },
  Project: {
    module: "Project Management",
    description: "Workspace projects, prompts, and embedded uploaded documents.",
    sourceFile: "backend/src/modules/projects/project.model.ts",
  },
  ProjectDocumentExtraction: {
    module: "BRD & Document Management",
    description: "Extracted text from project documents.",
    sourceFile: "backend/src/modules/project-analysis/models/project-document-extraction.model.ts",
  },
  ProjectRequirementAnalysis: {
    module: "User Stories & Technical Documentation",
    description: "Requirement analysis jobs and structured BRD-style results.",
    sourceFile: "backend/src/modules/project-analysis/models/project-requirement-analysis.model.ts",
  },
  ProjectStoryGeneration: {
    module: "User Stories & Technical Documentation",
    description: "User-story generation jobs.",
    sourceFile: "backend/src/modules/project-analysis/models/project-story-generation.model.ts",
  },
  ProjectUserStory: {
    module: "User Stories & Technical Documentation",
    description: "Generated and reviewed user stories.",
    sourceFile: "backend/src/modules/project-analysis/models/project-user-story.model.ts",
  },
  ProjectTechnicalDesignJob: {
    module: "User Stories & Technical Documentation",
    description: "Technical design generation jobs.",
    sourceFile: "backend/src/modules/project-analysis/models/project-technical-design-job.model.ts",
  },
  ProjectTechnicalDesign: {
    module: "User Stories & Technical Documentation",
    description: "Current technical design documents for approved user stories.",
    sourceFile: "backend/src/modules/project-analysis/models/project-technical-design.model.ts",
  },
  ProjectTechnicalDesignVersion: {
    module: "User Stories & Technical Documentation",
    description: "Archived technical design versions.",
    sourceFile: "backend/src/modules/project-analysis/models/project-technical-design-version.model.ts",
  },
  ProjectCodeGenerationJob: {
    module: "AI Code Generation",
    description: "Salesforce code generation jobs.",
    sourceFile: "backend/src/modules/code-generation/models/project-code-generation-job.model.ts",
  },
  ProjectGeneratedArtifact: {
    module: "AI Code Generation",
    description: "Generated Salesforce source artifacts awaiting review.",
    sourceFile: "backend/src/modules/code-generation/models/project-generated-artifact.model.ts",
  },
  ProjectGeneratedArtifactVersion: {
    module: "AI Code Generation",
    description: "Archived generated artifact versions.",
    sourceFile: "backend/src/modules/code-generation/models/project-generated-artifact-version.model.ts",
  },
  MigrationRecord: {
    module: "Audit Logs & System Management",
    description: "Applied or failed database migration records.",
    sourceFile: "backend/src/database/migrations/migration-record.model.ts",
  },
};

const ALL_MODELS: AnyModel[] = [
  User,
  Session,
  PasswordReset,
  EmailVerification,
  GoogleOAuthState,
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
  ProjectDocumentExtraction,
  ProjectRequirementAnalysis,
  ProjectStoryGeneration,
  ProjectUserStory,
  ProjectTechnicalDesignJob,
  ProjectTechnicalDesign,
  ProjectTechnicalDesignVersion,
  ProjectCodeGenerationJob,
  ProjectGeneratedArtifact,
  ProjectGeneratedArtifactVersion,
];

function formatDefault(value: unknown): string {
  if (value === undefined) return "";
  if (typeof value === "function") {
    if (value === Date.now) return "Date.now";
    return value.name ? `${value.name}()` : "function";
  }
  try {
    return JSON.stringify(value);
  } catch {
    return "Not explicitly defined";
  }
}

function isRequired(path: any): boolean {
  const required = path.options?.required;
  if (required === true) return true;
  if (Array.isArray(required) && required[0] === true) return true;
  return path.isRequired === true;
}

function isUnique(path: any): boolean {
  return path.options?.unique === true;
}

function enumValues(path: any): string[] {
  const raw = path.enumValues?.length ? path.enumValues : path.options?.enum;
  return Array.isArray(raw) ? raw.map(String) : [];
}

function refOf(path: any): string {
  return String(path.options?.ref ?? path.caster?.options?.ref ?? "");
}

function validationText(path: any): string {
  const options = path.options ?? {};
  const parts: string[] = [];
  if (options.minlength != null) parts.push(`minlength=${options.minlength}`);
  if (options.maxlength != null) parts.push(`maxlength=${options.maxlength}`);
  if (options.min != null) parts.push(`min=${options.min}`);
  if (options.max != null) parts.push(`max=${options.max}`);
  if (options.trim) parts.push("trim");
  if (options.lowercase) parts.push("lowercase");
  if (options.uppercase) parts.push("uppercase");
  if (options.match) parts.push(`match=${String(options.match)}`);
  if (options.select === false) parts.push("select:false");
  if (options.immutable) parts.push("immutable");
  if (options.sparse) parts.push("sparse");
  if (options.index === true) parts.push("index:true");
  if (typeof options.required === "function") parts.push("required:function");
  return parts.join("; ");
}

function childSchema(path: any): Schema | undefined {
  return path.schema ?? path.caster?.schema;
}

function arrayItemType(path: any): string {
  if (path.instance !== "Array") return "";
  if (path.schema || path.caster?.schema) return "Subdocument";
  if (path.caster?.instance) return String(path.caster.instance);
  if (path.caster?.options?.type?.name) return String(path.caster.options.type.name);
  return "Not explicitly defined";
}

function dataTypeOf(path: any): string {
  if (path.instance === "Array") return "Array";
  if (path.schema && path.instance !== "Array") return "Subdocument";
  if (path.instance === "Mixed") return "Mixed";
  return String(path.instance || "Not explicitly defined");
}

function describeSchemaShape(schema: Schema, depth = 0): string {
  if (depth > 4) return "{…}";
  const entries: string[] = [];
  for (const [key, path] of Object.entries(schema.paths) as Array<[string, any]>) {
    if (key.includes(".")) continue;
    if (key === "__v") continue;
    const nested = childSchema(path);
    if (path.instance === "Array" && nested) {
      entries.push(`${key}: [${describeSchemaShape(nested, depth + 1)}]`);
    } else if (nested) {
      entries.push(`${key}: ${describeSchemaShape(nested, depth + 1)}`);
    } else if (path.instance === "Array") {
      entries.push(`${key}: ${arrayItemType(path)}[]`);
    } else {
      entries.push(`${key}: ${path.instance}`);
    }
  }
  return `{ ${entries.join("; ")} }`;
}

function dataStructureOf(path: any): string {
  const nested = childSchema(path);
  if (path.instance === "Array" && nested) {
    return `Array of subdocuments ${describeSchemaShape(nested)}`;
  }
  if (nested) {
    return `Embedded subdocument ${describeSchemaShape(nested)}`;
  }
  if (path.instance === "Array") {
    return `Array<${arrayItemType(path)}>`;
  }
  if (path.instance === "Mixed") return "Mixed / unstructured";
  if (path.instance === "ObjectId") {
    const ref = refOf(path);
    return ref ? `ObjectId -> ${ref}` : "ObjectId";
  }
  return String(path.instance || "Not explicitly defined");
}

function fieldDescription(fieldName: string, path: any, generated: boolean): string {
  const notes: string[] = [];
  if (generated) notes.push("Mongoose-generated field.");
  else notes.push("Explicit schema field.");
  const ref = refOf(path);
  if (ref) notes.push(`Mongoose ref: ${ref}.`);
  if (path.options?.select === false) notes.push("Excluded from queries by default (select: false).");
  if (path.options?.sparse) notes.push("Sparse unique index option is set.");
  if (fieldName === "createdAt" || fieldName === "updatedAt") {
    notes.push("Created by schema timestamps: true.");
  }
  return notes.join(" ");
}

function walkSchema(
  schema: Schema,
  prefix: string,
  collectionName: string,
  modelName: string,
  fields: FieldRow[],
  relationships: RelationshipRow[],
  enums: EnumRow[],
) {
  for (const [key, path] of Object.entries(schema.paths) as Array<[string, any]>) {
    if (key.includes(".")) continue;
    if (key === "__v") continue;
    const fieldName = prefix ? `${prefix}.${key}` : key;
    const nested = childSchema(path);
    const ref = refOf(path);
    const enumsForPath = enumValues(path);
    const unique = isUnique(path);

    fields.push({
      collectionName,
      modelName,
      fieldName,
      dataType: dataTypeOf(path),
      dataStructure: dataStructureOf(path),
      required: isRequired(path) ? "Yes" : "No",
      unique: unique ? "Yes" : "No",
      defaultValue: formatDefault(path.options?.default),
      enumValues: enumsForPath.join(", "),
      referenceCollection: ref,
      arrayItemType: arrayItemType(path),
      validation: validationText(path),
      description: fieldDescription(fieldName, path, key === "_id" && !prefix),
    });

    if (enumsForPath.length > 0) {
      enums.push({
        collectionName,
        fieldName,
        enumName: `${modelName}.${fieldName}`,
        allowedValues: enumsForPath.join(", "),
        defaultValue: formatDefault(path.options?.default),
        description: "Schema enum constraint.",
      });
    }

    if (ref) {
      const isArray = path.instance === "Array";
      relationships.push({
        sourceCollection: collectionName,
        sourceField: fieldName,
        referenceCollection: ref,
        referenceField: "_id",
        relationshipType: isArray ? "One-to-Many (array of ObjectId refs)" : "Many-to-One (ObjectId ref)",
        description: isArray
          ? `Array of ObjectId values referencing ${ref}._id.`
          : `ObjectId referencing ${ref}._id.`,
      });
    }

    if (nested) {
      relationships.push({
        sourceCollection: collectionName,
        sourceField: fieldName,
        referenceCollection: collectionName,
        referenceField: fieldName,
        relationshipType:
          path.instance === "Array" ? "One-to-Many (embedded documents)" : "One-to-One (embedded document)",
        description:
          path.instance === "Array"
            ? "Embedded document array. Stored inside the parent document."
            : "Embedded subdocument. Stored inside the parent document.",
      });
      walkSchema(nested, fieldName, collectionName, modelName, fields, relationships, enums);
    }
  }
}

function collectIndexes(model: AnyModel, collectionName: string): IndexRow[] {
  const rows: IndexRow[] = [
    {
      collectionName,
      indexName: "_id_",
      indexedFields: "_id: 1",
      indexType: "Default primary key",
      unique: "Yes",
      sparse: "No",
      ttl: "",
      partialFilter: "",
      purpose: "MongoDB default unique index on _id. Mongoose-generated.",
    },
  ];

  for (const [fields, options] of model.schema.indexes()) {
    const keys = fields as Record<string, number | string>;
    const keyText = Object.entries(keys)
      .map(([name, dir]) => `${name}: ${dir}`)
      .join(", ");
    const ttl =
      typeof options?.expireAfterSeconds === "number"
        ? String(options.expireAfterSeconds)
        : "";
    const partial =
      options?.partialFilterExpression != null
        ? JSON.stringify(options.partialFilterExpression)
        : "";
    const named =
      typeof options?.name === "string"
        ? options.name
        : Object.entries(keys)
            .map(([name, dir]) => `${name}_${dir}`)
            .join("_");
    const purposeParts: string[] = ["Declared on the Mongoose schema."];
    if (options?.unique) purposeParts.push("Enforces uniqueness.");
    if (ttl !== "") purposeParts.push("TTL index (expireAfterSeconds).");
    if (partial) purposeParts.push("Partial filter expression is set.");
    rows.push({
      collectionName,
      indexName: named,
      indexedFields: keyText,
      indexType: ttl !== "" ? "TTL" : Object.keys(keys).length > 1 ? "Compound" : "Single-field",
      unique: options?.unique ? "Yes" : "No",
      sparse: options?.sparse ? "Yes" : "No",
      ttl,
      partialFilter: partial,
      purpose: purposeParts.join(" "),
    });
  }
  return rows;
}

function styleHeader(row: ExcelJS.Row, argb: string) {
  row.font = { bold: true, color: { argb: "FFFFFFFF" }, name: "Calibri", size: 11 };
  row.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  row.height = 28;
  row.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb } };
    cell.border = {
      top: { style: "thin", color: { argb: "FF9CA3AF" } },
      left: { style: "thin", color: { argb: "FF9CA3AF" } },
      bottom: { style: "thin", color: { argb: "FF9CA3AF" } },
      right: { style: "thin", color: { argb: "FF9CA3AF" } },
    };
  });
}

function styleDataRow(row: ExcelJS.Row, index: number, requiredCol?: number, uniqueCol?: number) {
  row.alignment = { vertical: "top", wrapText: true };
  row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    cell.border = {
      top: { style: "thin", color: { argb: "FFE5E7EB" } },
      left: { style: "thin", color: { argb: "FFE5E7EB" } },
      bottom: { style: "thin", color: { argb: "FFE5E7EB" } },
      right: { style: "thin", color: { argb: "FFE5E7EB" } },
    };
    const required = requiredCol != null && row.getCell(requiredCol).value === "Yes";
    const unique = uniqueCol != null && row.getCell(uniqueCol).value === "Yes";
    if (required && colNumber === requiredCol) {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF3C7" } };
      cell.font = { bold: true, color: { argb: "FF92400E" } };
    } else if (unique && colNumber === uniqueCol) {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFED7AA" } };
      cell.font = { bold: true, color: { argb: "FF9A3412" } };
    } else if (index % 2 === 0) {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
    }
  });
}

function configureSheet(
  sheet: ExcelJS.Worksheet,
  headers: string[],
  widths: number[],
  headerColor: string,
) {
  sheet.addRow(headers);
  styleHeader(sheet.getRow(1), headerColor);
  sheet.views = [{ state: "frozen", ySplit: 1, activeCell: "A2" }];
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: headers.length },
  };
  widths.forEach((width, index) => {
    sheet.getColumn(index + 1).width = width;
  });
  sheet.properties.defaultRowHeight = 18;
}

async function main() {
  const registeredNames = new Set(getRegisteredModels().map((model) => model.modelName));
  const fields: FieldRow[] = [];
  const relationships: RelationshipRow[] = [];
  const indexes: IndexRow[] = [];
  const enums: EnumRow[] = [];
  const summaries: Array<{
    collectionName: string;
    modelName: string;
    description: string;
    module: string;
    totalFields: number;
    related: string;
    inIndexRegistry: string;
    sourceFile: string;
  }> = [];

  const modelByName = new Map(ALL_MODELS.map((model) => [model.modelName, model]));
  if (modelByName.size !== ALL_MODELS.length) {
    throw new Error("Duplicate model names while loading schemas.");
  }

  for (const model of ALL_MODELS) {
    const catalog = MODEL_CATALOG[model.modelName];
    if (!catalog) {
      throw new Error(`Missing catalog entry for ${model.modelName}`);
    }
    const collectionName = model.collection.name;
    const start = fields.length;
    walkSchema(model.schema, "", collectionName, model.modelName, fields, relationships, enums);

    const versionKey = model.schema.get("versionKey");
    if (versionKey) {
      fields.push({
        collectionName,
        modelName: model.modelName,
        fieldName: String(versionKey),
        dataType: "Number",
        dataStructure: "Number",
        required: "No",
        unique: "No",
        defaultValue: "",
        enumValues: "",
        referenceCollection: "",
        arrayItemType: "",
        validation: "",
        description: "Mongoose-generated version key (__v).",
      });
    }

    const modelFields = fields.slice(start);
    const related = [
      ...new Set(
        modelFields
          .map((field) => field.referenceCollection)
          .filter((value) => value && value !== model.modelName),
      ),
    ].join(", ");
    summaries.push({
      collectionName,
      modelName: model.modelName,
      description: catalog.description,
      module: catalog.module,
      totalFields: modelFields.length,
      related,
      inIndexRegistry: registeredNames.has(model.modelName) ? "Yes" : "No",
      sourceFile: catalog.sourceFile,
    });
    indexes.push(...collectIndexes(model, collectionName));
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "HighRev.ai schema audit";
  workbook.created = new Date();
  workbook.modified = new Date();

  const overview = workbook.addWorksheet("Database Overview", {
    properties: { tabColor: { argb: "FF0F766E" } },
  });
  configureSheet(
    overview,
    ["Property", "Value"],
    [42, 110],
    "FF0F766E",
  );
  const overviewRows: Array<[string, string]> = [
    ["Project Name", "HighRev.ai"],
    ["Database Name", "Taken from the MONGODB_URI path at runtime. Not hardcoded in application schemas."],
    ["Database Type", "Document database"],
    ["Database Technology", "MongoDB with Mongoose ODM"],
    [
      "Database Connection Architecture",
      "Express API process loads Env from backend/src/config/env.ts, then connectDatabase() in backend/src/database/mongoose.ts uses mongoose.connect(MONGODB_URI). Pool size and timeouts come from env. autoIndex is false; expected indexes are declared on schemas and synced by backend/src/database/indexes/index-sync.ts.",
    ],
    ["Total Number of Models/Collections", String(ALL_MODELS.length)],
    ["Total Number of Fields", String(fields.length)],
    ["Total Relationships", String(relationships.length)],
    ["Total Indexes (including default _id_)", String(indexes.length)],
    ["Total Enum Fields", String(enums.length)],
    [
      "Database Configuration File Locations",
      [
        "backend/src/config/env.ts",
        "backend/src/database/mongoose.ts",
        "backend/src/database/connection-options.ts",
        "backend/src/database/schema-conventions.ts",
        "backend/src/database/indexes/index-registry.ts",
        "backend/src/database/indexes/index-sync.ts",
        "backend/.env.example (variable names only; secrets are not documented)",
      ].join("\n"),
    ],
    [
      "Models not in index-registry.ts",
      ALL_MODELS.filter((model) => !registeredNames.has(model.modelName))
        .map((model) => model.modelName)
        .join(", ") || "None",
    ],
    [
      "Audit log persistence",
      "Audit helper types exist in backend/src/database/audit but there is no Mongoose AuditLog model or collection.",
    ],
    ["Generated On", new Date().toISOString()],
  ];
  overviewRows.forEach((item, index) => {
    const row = overview.addRow(item);
    styleDataRow(row, index);
    row.getCell(1).font = { bold: true };
  });

  const summarySheet = workbook.addWorksheet("Collection Summary", {
    properties: { tabColor: { argb: "FF1D4ED8" } },
  });
  configureSheet(
    summarySheet,
    [
      "S.No",
      "Collection Name",
      "Model Name",
      "Description",
      "Module",
      "Total Fields",
      "Related Collections",
      "In Index Registry",
      "Source File",
    ],
    [8, 36, 36, 70, 38, 14, 50, 18, 70],
    "FF1D4ED8",
  );
  const fieldStartRow = new Map<string, number>();
  summaries.forEach((item, index) => {
    const row = summarySheet.addRow([
      index + 1,
      item.collectionName,
      item.modelName,
      item.description,
      item.module,
      item.totalFields,
      item.related,
      item.inIndexRegistry,
      item.sourceFile,
    ]);
    styleDataRow(row, index);
    if (item.inIndexRegistry === "No") {
      row.getCell(8).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFECACA" } };
    }
  });

  const fieldSheet = workbook.addWorksheet("Field Documentation", {
    properties: { tabColor: { argb: "FF7C3AED" } },
  });
  configureSheet(
    fieldSheet,
    [
      "S.No",
      "Collection Name",
      "Model Name",
      "Field Name",
      "Data Type",
      "Data Structure",
      "Required",
      "Unique",
      "Default Value",
      "Enum Values",
      "Reference Collection",
      "Array Item Type",
      "Validation",
      "Description",
    ],
    [8, 32, 32, 40, 16, 55, 12, 12, 20, 40, 32, 18, 36, 55],
    "FF7C3AED",
  );
  fields.forEach((field, index) => {
    if (!fieldStartRow.has(field.collectionName)) {
      fieldStartRow.set(field.collectionName, index + 2);
    }
    const row = fieldSheet.addRow([
      index + 1,
      field.collectionName,
      field.modelName,
      field.fieldName,
      field.dataType,
      field.dataStructure,
      field.required,
      field.unique,
      field.defaultValue,
      field.enumValues,
      field.referenceCollection,
      field.arrayItemType,
      field.validation,
      field.description,
    ]);
    styleDataRow(row, index, 7, 8);
  });
  summarySheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const collectionName = String(row.getCell(2).value ?? "");
    const target = fieldStartRow.get(collectionName);
    if (target) {
      row.getCell(2).value = {
        text: collectionName,
        hyperlink: `#'Field Documentation'!A${target}`,
      };
      row.getCell(2).font = { color: { argb: "FF1D4ED8" }, underline: true };
    }
  });

  const relSheet = workbook.addWorksheet("Relationships", {
    properties: { tabColor: { argb: "FFB45309" } },
  });
  configureSheet(
    relSheet,
    [
      "S.No",
      "Source Collection",
      "Source Field",
      "Reference Collection",
      "Reference Field",
      "Relationship Type",
      "Description",
    ],
    [8, 32, 40, 32, 20, 40, 70],
    "FFB45309",
  );
  relationships.forEach((item, index) => {
    const row = relSheet.addRow([
      index + 1,
      item.sourceCollection,
      item.sourceField,
      item.referenceCollection,
      item.referenceField,
      item.relationshipType,
      item.description,
    ]);
    styleDataRow(row, index);
  });

  const indexSheet = workbook.addWorksheet("Indexes & Constraints", {
    properties: { tabColor: { argb: "FFBE185D" } },
  });
  configureSheet(
    indexSheet,
    [
      "S.No",
      "Collection Name",
      "Index Name",
      "Indexed Fields",
      "Index Type",
      "Unique",
      "Sparse",
      "TTL",
      "Partial Filter",
      "Purpose",
    ],
    [8, 32, 40, 50, 20, 12, 12, 12, 40, 55],
    "FFBE185D",
  );
  indexes.forEach((item, index) => {
    const row = indexSheet.addRow([
      index + 1,
      item.collectionName,
      item.indexName,
      item.indexedFields,
      item.indexType,
      item.unique,
      item.sparse,
      item.ttl,
      item.partialFilter,
      item.purpose,
    ]);
    styleDataRow(row, index, undefined, 6);
  });

  const enumSheet = workbook.addWorksheet("Enums & Constants", {
    properties: { tabColor: { argb: "FF0369A1" } },
  });
  configureSheet(
    enumSheet,
    [
      "S.No",
      "Collection Name",
      "Field Name",
      "Enum / Constant Name",
      "Allowed Values",
      "Default Value",
      "Description",
    ],
    [8, 32, 40, 50, 70, 20, 40],
    "FF0369A1",
  );
  enums.forEach((item, index) => {
    const row = enumSheet.addRow([
      index + 1,
      item.collectionName,
      item.fieldName,
      item.enumName,
      item.allowedValues,
      item.defaultValue,
      item.description,
    ]);
    styleDataRow(row, index);
  });

  const moduleSheet = workbook.addWorksheet("Module Mapping", {
    properties: { tabColor: { argb: "FF365314" } },
  });
  configureSheet(
    moduleSheet,
    [
      "S.No",
      "Module",
      "Implemented Collections",
      "Model Names",
      "Status",
      "Notes",
    ],
    [8, 42, 70, 70, 18, 80],
    "FF365314",
  );
  const extraNotes: Record<string, string> = {
    "Organization Explorer":
      "No dedicated explorer collection. The UI reads Salesforce metadata snapshot collections.",
    "Relationship & Dependency Mapping":
      "No dedicated graph collection. Relationship rows are stored in salesforcerelationshipmetadatas.",
    "BRD & Document Management":
      "Uploaded files are embedded on projects.documents. Extracted text is projectdocumentextractions. Binary files are stored on disk, not in MongoDB.",
    "Code Validation & Deployment": "No Mongoose models for validation or deployment jobs exist yet.",
    "Tasks & Activities": "No Task or Activity Mongoose models exist yet.",
    "Audit Logs & System Management":
      "MigrationRecord is implemented. Audit helper types exist without a persisted AuditLog collection.",
  };
  MODULES.forEach((moduleName, index) => {
    const models = summaries.filter((item) => item.module === moduleName);
    const extra =
      moduleName === "Relationship & Dependency Mapping"
        ? summaries.filter((item) => item.modelName === "SalesforceRelationshipMetadata")
        : [];
    const combined = [...models, ...extra.filter((item) => !models.includes(item))];
    const row = moduleSheet.addRow([
      index + 1,
      moduleName,
      combined.map((item) => item.collectionName).join(", ") || "None",
      combined.map((item) => item.modelName).join(", ") || "None",
      combined.length > 0 ? "Implemented" : "No database model",
      extraNotes[moduleName] ?? "",
    ]);
    styleDataRow(row, index);
    if (combined.length === 0) {
      row.getCell(5).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFECACA" } };
    }
  });

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
  const docsDir = path.join(root, "docs");
  await mkdir(docsDir, { recursive: true });
  const outputPath = path.join(docsDir, "HighRev_Database_Documentation.xlsx");
  await workbook.xlsx.writeFile(outputPath);

  const missingCatalog = ALL_MODELS.filter((model) => !MODEL_CATALOG[model.modelName]).map(
    (model) => model.modelName,
  );
  const audit = {
    outputPath,
    models: ALL_MODELS.length,
    fields: fields.length,
    relationships: relationships.length,
    indexes: indexes.length,
    enums: enums.length,
    missingFromIndexRegistry: ALL_MODELS.filter((model) => !registeredNames.has(model.modelName)).map(
      (model) => model.modelName,
    ),
    modulesWithoutModels: MODULES.filter(
      (moduleName) => !summaries.some((item) => item.module === moduleName) && moduleName !== "Relationship & Dependency Mapping" && moduleName !== "Organization Explorer" && moduleName !== "BRD & Document Management" && moduleName !== "Audit Logs & System Management",
    ),
    missingCatalog,
  };
  await writeFile(path.join(docsDir, "database-documentation-audit.json"), JSON.stringify(audit, null, 2));
  console.log(JSON.stringify(audit, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
