import type { Logger } from "pino";
import type { Types } from "mongoose";
import type { Env } from "../../../config/env.js";
import { AppError } from "../../../middleware/error-handler.js";
import type { createSalesforceService } from "../salesforce.service.js";
import { MetadataExtractionJob } from "./models/metadata-extraction-job.model.js";
import { SalesforceMetadataSnapshot } from "./models/salesforce-metadata-snapshot.model.js";
import { SalesforceProfileMetadata } from "./models/salesforce-profile-metadata.model.js";
import { SalesforcePermissionSetMetadata } from "./models/salesforce-permission-set-metadata.model.js";
import { SalesforcePermissionSetGroupMetadata } from "./models/salesforce-permission-set-group-metadata.model.js";
import { SalesforceObjectPermissionMetadata } from "./models/salesforce-object-permission-metadata.model.js";
import { SalesforceFieldPermissionMetadata } from "./models/salesforce-field-permission-metadata.model.js";
import { SalesforceSystemPermissionMetadata } from "./models/salesforce-system-permission-metadata.model.js";
import { SalesforceComponentAccessMetadata } from "./models/salesforce-component-access-metadata.model.js";
import { withSalesforceJobToken } from "./metadata-token-context.js";
import type { MetadataExtractionJobRunner } from "./metadata-queue.js";
import type { SalesforceSecurityClient } from "./salesforce-security.client.js";
import { createSecurityClientWithFieldDiscovery } from "./salesforce-clients-with-describe.js";
import { bulkInsertInBatches } from "./mongodb-bulk-insert.js";
import {
  createEmptyExtractionCoverage,
  recordFailureReason,
} from "./extraction-coverage.types.js";
import { resolveSecurityExtractionStatus } from "./extraction-status.logic.js";
import { chunkArray, decodeMetadataContent } from "./metadata-chunk.js";
import { logMetadataExtractionAudit } from "./metadata-extraction-audit.js";
import {
  extractSystemPermissionsFromPermissionSet,
  mapSetupEntityTypeToComponentType,
  parseProfileMetadataXml,
} from "./security-metadata-parser.js";
import type { SecurityParentKind } from "./models/salesforce-object-permission-metadata.model.js";

export type SecurityExtractionProcessorDeps = {
  env: Env;
  logger?: Logger;
  salesforceService: ReturnType<typeof createSalesforceService>;
  createSecurityClient?: (input: {
    instanceUrl: string;
    accessToken: string;
  }) => SalesforceSecurityClient | Promise<SalesforceSecurityClient>;
  permissionBulkBatchSize?: number;
};

type ParentContext = {
  kind: SecurityParentKind;
  salesforcePermissionSetId: string;
  profileMetadataId?: Types.ObjectId;
  permissionSetMetadataId?: Types.ObjectId;
};

function fieldApiNameFromSalesforceField(field: string, objectApiName: string): string {
  if (field.includes(".")) {
    const parts = field.split(".");
    return parts[parts.length - 1] ?? field;
  }
  if (field.endsWith(objectApiName)) {
    return field.slice(0, field.length - objectApiName.length);
  }
  return field;
}

async function resolveSecurityClient(
  deps: SecurityExtractionProcessorDeps,
  connection: { instanceUrl: string; accessToken: string },
): Promise<SalesforceSecurityClient> {
  if (deps.createSecurityClient) {
    return await deps.createSecurityClient(connection);
  }
  return createSecurityClientWithFieldDiscovery({
    instanceUrl: connection.instanceUrl,
    accessToken: connection.accessToken,
    apiVersion: deps.env.SALESFORCE_API_VERSION,
    maxAttempts: deps.env.SALESFORCE_METADATA_MAX_RETRIES,
  });
}

export function createSecurityExtractionProcessor(
  deps: SecurityExtractionProcessorDeps,
): MetadataExtractionJobRunner {
  async function run(jobId: string): Promise<void> {
    const job = await MetadataExtractionJob.findOneAndUpdate(
      {
        _id: jobId,
        jobType: "security_metadata",
        status: { $in: ["pending", "failed"] },
      },
      {
        $set: {
          status: "processing",
          startedAt: new Date(),
          progressPercent: 0,
          errorMessage: undefined,
          errorCode: undefined,
          failedAt: undefined,
        },
      },
      { new: true },
    );

    if (!job) {
      return;
    }

    const latestVersion =
      (await SalesforceMetadataSnapshot.findOne({
        workspaceId: job.workspaceId,
        salesforceConnectionId: job.salesforceConnectionId,
      })
        .sort({ version: -1 })
        .select("version"))?.version ?? 0;

    const snapshot = await SalesforceMetadataSnapshot.create({
      workspaceId: job.workspaceId,
      salesforceConnectionId: job.salesforceConnectionId,
      extractionJobId: job._id,
      version: latestVersion + 1,
      snapshotKind: "security_metadata",
      status: "processing",
      salesforceApiVersion: deps.env.SALESFORCE_API_VERSION,
      startedAt: job.startedAt ?? new Date(),
    });

    let profileCount = 0;
    let permissionSetCount = 0;
    let permissionSetGroupCount = 0;
    let grantedObjectPermissionCount = 0;
    let grantedFieldPermissionCount = 0;
    let systemPermissionCount = 0;
    let componentAccessCount = 0;
    let failedComponentCount = 0;
    const coverage = createEmptyExtractionCoverage();
    const permissionBulkBatchSize = deps.permissionBulkBatchSize ?? 500;

    const parentByPermissionSetId = new Map<string, ParentContext>();
    const readBatchSize = deps.env.SALESFORCE_METADATA_READ_BATCH_SIZE;

    logMetadataExtractionAudit(deps.logger, {
      action: "metadata.extraction.started",
      actorId: job.createdBy.toString(),
      workspaceId: job.workspaceId.toString(),
      salesforceConnectionId: job.salesforceConnectionId.toString(),
      jobId: job._id.toString(),
      jobType: job.jobType,
      snapshotId: snapshot._id.toString(),
      result: "processing",
    });

    try {
      const data = await withSalesforceJobToken(
        deps.salesforceService,
        jobId,
        async (connection) => {
          const client = await resolveSecurityClient(deps, connection);
          const [
            permissionSets,
            groups,
            groupComponents,
            objectPermissions,
            fieldPermissions,
            setupEntityAccess,
          ] = await Promise.all([
            client.queryAllPermissionSets(),
            client.queryAllPermissionSetGroups(),
            client.queryAllPermissionSetGroupComponents(),
            client.queryAllObjectPermissions(),
            client.queryAllFieldPermissions(),
            client.queryAllSetupEntityAccess(),
          ]);
          return {
            permissionSets,
            groups,
            groupComponents,
            objectPermissions,
            fieldPermissions,
            setupEntityAccess,
          };
        },
      );

      await MetadataExtractionJob.updateOne(
        { _id: job._id },
        { $set: { progressPercent: 25 } },
      );

      const profileNamesForMetadata: string[] = [];
      const permissionSetNamesForMetadata: string[] = [];

      for (const record of data.permissionSets) {
        try {
          const userLicense = record.License?.Name ?? undefined;
          const systemPermissions = extractSystemPermissionsFromPermissionSet(record);

          if (record.IsOwnedByProfile) {
            const profileId = record.ProfileId ?? record.Id;
            const profileDoc = await SalesforceProfileMetadata.create({
              workspaceId: job.workspaceId,
              salesforceConnectionId: job.salesforceConnectionId,
              extractionJobId: job._id,
              snapshotId: snapshot._id,
              salesforceProfileId: profileId,
              salesforcePermissionSetId: record.Id,
              name: record.Name,
              label: record.Label,
              description: record.Description ?? undefined,
              userLicense,
            });
            profileCount += 1;
            parentByPermissionSetId.set(record.Id, {
              kind: "profile",
              salesforcePermissionSetId: record.Id,
              profileMetadataId: profileDoc._id,
            });
            profileNamesForMetadata.push(record.Name);
          } else {
            const psDoc = await SalesforcePermissionSetMetadata.create({
              workspaceId: job.workspaceId,
              salesforceConnectionId: job.salesforceConnectionId,
              extractionJobId: job._id,
              snapshotId: snapshot._id,
              salesforcePermissionSetId: record.Id,
              apiName: record.Name,
              label: record.Label,
              description: record.Description ?? undefined,
              namespacePrefix: record.NamespacePrefix ?? undefined,
              userLicense,
              permissionSetType: record.Type ?? undefined,
            });
            permissionSetCount += 1;
            parentByPermissionSetId.set(record.Id, {
              kind: "permission_set",
              salesforcePermissionSetId: record.Id,
              permissionSetMetadataId: psDoc._id,
            });
            permissionSetNamesForMetadata.push(record.Name);
          }

          const parent = parentByPermissionSetId.get(record.Id);
          if (!parent) {
            continue;
          }

          for (const permission of systemPermissions) {
            if (!permission.enabled) {
              continue;
            }
            await SalesforceSystemPermissionMetadata.create({
              workspaceId: job.workspaceId,
              salesforceConnectionId: job.salesforceConnectionId,
              extractionJobId: job._id,
              snapshotId: snapshot._id,
              parentKind: parent.kind,
              parentSalesforcePermissionSetId: parent.salesforcePermissionSetId,
              profileMetadataId: parent.profileMetadataId,
              permissionSetMetadataId: parent.permissionSetMetadataId,
              permissionApiName: permission.permissionApiName,
              enabled: permission.enabled,
            });
            systemPermissionCount += 1;
          }
        } catch {
          failedComponentCount += 1;
        }
      }

      for (const chunk of chunkArray(profileNamesForMetadata, readBatchSize)) {
        try {
          const profileXml = await withSalesforceJobToken(
            deps.salesforceService,
            jobId,
            async (connection) => {
              const client = await resolveSecurityClient(deps, connection);
              return client.readMetadata("Profile", chunk);
            },
          );

          for (const item of profileXml) {
            try {
              const profile = await SalesforceProfileMetadata.findOne({
                snapshotId: snapshot._id,
                name: item.fullName,
              });
              if (!profile) {
                continue;
              }
              const parsed = parseProfileMetadataXml(
                decodeMetadataContent(item.content),
              );
              profile.description = profile.description ?? parsed.description;
              profile.userLicense = profile.userLicense ?? parsed.userLicense;
              profile.loginHours = parsed.loginHours;
              profile.loginIpRanges = parsed.loginIpRanges;
              profile.tabVisibilities = parsed.tabVisibilities;
              profile.applicationVisibilities = parsed.applicationVisibilities;
              profile.apexClassAccesses = parsed.apexClassAccesses;
              profile.pageAccesses = parsed.pageAccesses;
              await profile.save();
            } catch (error) {
              failedComponentCount += 1;
              coverage.failedPersist += 1;
              recordFailureReason(
                coverage,
                "profile_metadata_enrichment",
                error instanceof Error ? error.message : item.fullName,
              );
            }
          }
        } catch (error) {
          deps.logger?.warn(
            { error: error instanceof Error ? error.message : error, chunkSize: chunk.length },
            "Profile Metadata API batch read failed; continuing with Tooling data only",
          );
          failedComponentCount += chunk.length;
          coverage.failedApi += chunk.length;
          recordFailureReason(
            coverage,
            "profile_metadata_batch_read",
            error instanceof Error ? error.message : undefined,
          );
        }
      }

      for (const chunk of chunkArray(permissionSetNamesForMetadata, readBatchSize)) {
        try {
          await withSalesforceJobToken(deps.salesforceService, jobId, async (connection) => {
            const client = await resolveSecurityClient(deps, connection);
            return client.readMetadata("PermissionSet", chunk);
          });
        } catch (error) {
          deps.logger?.warn(
            { error: error instanceof Error ? error.message : error, chunkSize: chunk.length },
            "PermissionSet Metadata API batch read failed; Tooling grants remain authoritative",
          );
          failedComponentCount += 1;
        }
      }

      const groupIncludedSets = new Map<string, string[]>();
      for (const component of data.groupComponents) {
        const apiName = component.PermissionSet?.Name;
        if (!apiName) {
          continue;
        }
        const list = groupIncludedSets.get(component.PermissionSetGroupId) ?? [];
        list.push(apiName);
        groupIncludedSets.set(component.PermissionSetGroupId, list);
      }

      for (const group of data.groups) {
        try {
          await SalesforcePermissionSetGroupMetadata.create({
            workspaceId: job.workspaceId,
            salesforceConnectionId: job.salesforceConnectionId,
            extractionJobId: job._id,
            snapshotId: snapshot._id,
            salesforcePermissionSetGroupId: group.Id,
            developerName: group.DeveloperName,
            label: group.MasterLabel,
            description: group.Description ?? undefined,
            namespacePrefix: group.NamespacePrefix ?? undefined,
            status: group.Status ?? undefined,
            includedPermissionSetApiNames:
              groupIncludedSets.get(group.Id) ?? [],
            mutingPermissionSetApiName:
              group.MutingPermissionSet?.DeveloperName ?? undefined,
            mutingPermissionSetSalesforceId: group.MutingPermissionSetId ?? undefined,
          });
          permissionSetGroupCount += 1;
        } catch {
          failedComponentCount += 1;
        }
      }

      await MetadataExtractionJob.updateOne(
        { _id: job._id },
        { $set: { progressPercent: 60 } },
      );

      const objectPermissionDocs: Record<string, unknown>[] = [];
      for (const record of data.objectPermissions) {
        const parent = parentByPermissionSetId.get(record.ParentId);
        if (!parent) {
          continue;
        }
        objectPermissionDocs.push({
          workspaceId: job.workspaceId,
          salesforceConnectionId: job.salesforceConnectionId,
          extractionJobId: job._id,
          snapshotId: snapshot._id,
          salesforceObjectPermissionId: record.Id,
          parentKind: parent.kind,
          parentSalesforcePermissionSetId: parent.salesforcePermissionSetId,
          profileMetadataId: parent.profileMetadataId,
          permissionSetMetadataId: parent.permissionSetMetadataId,
          objectApiName: record.SobjectType,
          canRead: record.PermissionsRead,
          canCreate: record.PermissionsCreate,
          canEdit: record.PermissionsEdit,
          canDelete: record.PermissionsDelete,
          canViewAllRecords: record.PermissionsViewAllRecords,
          canModifyAllRecords: record.PermissionsModifyAllRecords,
        });
      }
      coverage.discovered += objectPermissionDocs.length;
      const objectBulk = await bulkInsertInBatches(
        SalesforceObjectPermissionMetadata,
        objectPermissionDocs,
        permissionBulkBatchSize,
      );
      grantedObjectPermissionCount = objectBulk.inserted;
      coverage.persisted += objectBulk.inserted;
      const objectBulkFailures = objectBulk.duplicateKey + objectBulk.otherErrors;
      failedComponentCount += objectBulkFailures;
      coverage.failedPersist += objectBulkFailures;

      const fieldPermissionDocs: Record<string, unknown>[] = [];
      for (const record of data.fieldPermissions) {
        const parent = parentByPermissionSetId.get(record.ParentId);
        if (!parent) {
          continue;
        }
        fieldPermissionDocs.push({
          workspaceId: job.workspaceId,
          salesforceConnectionId: job.salesforceConnectionId,
          extractionJobId: job._id,
          snapshotId: snapshot._id,
          salesforceFieldPermissionId: record.Id,
          parentKind: parent.kind,
          parentSalesforcePermissionSetId: parent.salesforcePermissionSetId,
          profileMetadataId: parent.profileMetadataId,
          permissionSetMetadataId: parent.permissionSetMetadataId,
          objectApiName: record.SobjectType,
          fieldApiName: fieldApiNameFromSalesforceField(
            record.Field,
            record.SobjectType,
          ),
          readable: record.PermissionsRead,
          editable: record.PermissionsEdit,
        });
      }
      coverage.discovered += fieldPermissionDocs.length;
      const fieldBulk = await bulkInsertInBatches(
        SalesforceFieldPermissionMetadata,
        fieldPermissionDocs,
        permissionBulkBatchSize,
      );
      grantedFieldPermissionCount = fieldBulk.inserted;
      coverage.persisted += fieldBulk.inserted;
      const fieldBulkFailures = fieldBulk.duplicateKey + fieldBulk.otherErrors;
      failedComponentCount += fieldBulkFailures;
      coverage.failedPersist += fieldBulkFailures;

      const componentAccessDocs: Record<string, unknown>[] = [];
      for (const record of data.setupEntityAccess) {
        const parent = parentByPermissionSetId.get(record.ParentId);
        if (!parent) {
          continue;
        }
        const componentType = mapSetupEntityTypeToComponentType(
          record.SetupEntityType,
        );
        componentAccessDocs.push({
          workspaceId: job.workspaceId,
          salesforceConnectionId: job.salesforceConnectionId,
          extractionJobId: job._id,
          snapshotId: snapshot._id,
          salesforceSetupEntityAccessId: record.Id,
          parentKind: parent.kind,
          parentSalesforcePermissionSetId: parent.salesforcePermissionSetId,
          profileMetadataId: parent.profileMetadataId,
          permissionSetMetadataId: parent.permissionSetMetadataId,
          componentType,
          componentSalesforceId: record.SetupEntityId,
          componentApiName: record.SetupEntity?.Name ?? record.SetupEntityId,
          namespacePrefix: record.SetupEntity?.NamespacePrefix ?? undefined,
        });
      }
      coverage.discovered += componentAccessDocs.length;
      const componentBulk = await bulkInsertInBatches(
        SalesforceComponentAccessMetadata,
        componentAccessDocs,
        permissionBulkBatchSize,
      );
      componentAccessCount = componentBulk.inserted;
      coverage.persisted += componentBulk.inserted;
      const componentBulkFailures =
        componentBulk.duplicateKey + componentBulk.otherErrors;
      failedComponentCount += componentBulkFailures;
      coverage.failedPersist += componentBulkFailures;

      const partialFailure = failedComponentCount > 0;
      const totalParents = profileCount + permissionSetCount;
      const completedAt = new Date();
      const finalStatus = resolveSecurityExtractionStatus({
        profileCount,
        permissionSetCount,
        failedComponentCount,
      });

      snapshot.status = finalStatus;
      snapshot.profileCount = profileCount;
      snapshot.permissionSetCount = permissionSetCount;
      snapshot.permissionSetGroupCount = permissionSetGroupCount;
      snapshot.grantedObjectPermissionCount = grantedObjectPermissionCount;
      snapshot.grantedFieldPermissionCount = grantedFieldPermissionCount;
      snapshot.systemPermissionCount = systemPermissionCount;
      snapshot.componentAccessCount = componentAccessCount;
      snapshot.failedComponentCount = failedComponentCount;
      snapshot.extractionCoverage = coverage;
      snapshot.completedAt = completedAt;
      if (partialFailure) {
        snapshot.errorSummary = `Failed security components: ${failedComponentCount}`;
      }
      if (totalParents === 0) {
        snapshot.errorSummary =
          "No Profile or Permission Set metadata was extracted";
      }
      await snapshot.save();

      await MetadataExtractionJob.updateOne(
        { _id: job._id },
        {
          $set: {
            status: finalStatus === "failed" ? "failed" : "completed",
            snapshotId: snapshot._id,
            completedAt: finalStatus === "failed" ? undefined : completedAt,
            failedAt: finalStatus === "failed" ? new Date() : undefined,
            progressPercent: 100,
            profileCount,
            permissionSetCount,
            permissionSetGroupCount,
            grantedObjectPermissionCount,
            grantedFieldPermissionCount,
            systemPermissionCount,
            componentAccessCount,
            failedComponentCount,
            partialFailure,
            errorMessage:
              finalStatus === "failed"
                ? "No Profile or Permission Set metadata was extracted"
                : partialFailure
                  ? `Partial security extraction with ${failedComponentCount} failures`
                  : undefined,
          },
        },
      );

      logMetadataExtractionAudit(deps.logger, {
        action:
          finalStatus === "failed"
            ? "metadata.extraction.failed"
            : partialFailure
              ? "metadata.extraction.partial"
              : "metadata.extraction.completed",
        actorId: job.createdBy.toString(),
        workspaceId: job.workspaceId.toString(),
        salesforceConnectionId: job.salesforceConnectionId.toString(),
        jobId: job._id.toString(),
        jobType: job.jobType,
        snapshotId: snapshot._id.toString(),
        result: finalStatus,
        failedComponentCount,
        errorCategory: finalStatus === "failed" ? "no_security_parents" : undefined,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Security extraction failed";

      snapshot.status = "failed";
      snapshot.errorSummary = message;
      snapshot.completedAt = new Date();
      await snapshot.save();

      await MetadataExtractionJob.updateOne(
        { _id: job._id },
        {
          $set: {
            status: "failed",
            failedAt: new Date(),
            errorMessage: message,
            errorCode:
              error instanceof AppError
                ? String(error.statusCode)
                : "SECURITY_EXTRACTION_FAILED",
          },
        },
      );
    }
  }

  return { run };
}