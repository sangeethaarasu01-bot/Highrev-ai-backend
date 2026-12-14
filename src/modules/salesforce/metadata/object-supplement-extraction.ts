import type { Logger } from "pino";
import type { Types } from "mongoose";
import { chunkArray, decodeMetadataContent } from "./metadata-chunk.js";
import { SalesforceValidationRuleMetadata } from "./models/salesforce-validation-rule-metadata.model.js";
import { SalesforceRecordTypeMetadata } from "./models/salesforce-record-type-metadata.model.js";
import { SalesforcePageLayoutMetadata } from "./models/salesforce-page-layout-metadata.model.js";
import {
  parseLayoutXml,
  parseRecordTypeXml,
  parseValidationRuleXml,
} from "./object-metadata-xml.parser.js";
import type { SalesforceMetadataApiClient } from "./salesforce-metadata-api.client.js";
import type { MetadataListItem } from "./salesforce-security.types.js";

const SUPPLEMENT_TYPES = ["ValidationRule", "RecordType", "Layout"] as const;
type SupplementType = (typeof SUPPLEMENT_TYPES)[number];

const XML_PREVIEW_MAX = 16_384;

function previewXml(xml: string): string {
  return xml.length <= XML_PREVIEW_MAX ? xml : xml.slice(0, XML_PREVIEW_MAX);
}

function fullNamesForType(items: MetadataListItem[], type: SupplementType): string[] {
  return items
    .filter((item) => item.type === type && item.fullName)
    .map((item) => item.fullName);
}

export async function extractObjectSupplementMetadata(input: {
  job: {
    _id: Types.ObjectId;
    workspaceId: Types.ObjectId;
    salesforceConnectionId: Types.ObjectId;
  };
  snapshotId: Types.ObjectId;
  readBatchSize: number;
  logger?: Logger;
  listAndRead: (action: (client: SalesforceMetadataApiClient) => Promise<void>) => Promise<void>;
}): Promise<{
  validationRuleCount: number;
  recordTypeCount: number;
  pageLayoutCount: number;
  supplementFailures: number;
}> {
  let validationRuleCount = 0;
  let recordTypeCount = 0;
  let pageLayoutCount = 0;
  let supplementFailures = 0;

  await input.listAndRead(async (client) => {
    let listed: MetadataListItem[];
    try {
      listed = await client.listMetadata([...SUPPLEMENT_TYPES]);
    } catch (error) {
      supplementFailures += 1;
      input.logger?.warn(
        { error },
        "Metadata API listMetadata failed for object supplements",
      );
      return;
    }

    for (const type of SUPPLEMENT_TYPES) {
      const names = fullNamesForType(listed, type);
      const chunks = chunkArray(names, input.readBatchSize);

      for (const chunk of chunks) {
        try {
          const records = await client.readMetadata(type, chunk);
          for (const record of records) {
            try {
              const xml = decodeMetadataContent(record.content);
              const preview = previewXml(xml);

              if (type === "ValidationRule") {
                const parsed = parseValidationRuleXml(xml, record.fullName);
                await SalesforceValidationRuleMetadata.create({
                  workspaceId: input.job.workspaceId,
                  salesforceConnectionId: input.job.salesforceConnectionId,
                  extractionJobId: input.job._id,
                  snapshotId: input.snapshotId,
                  ...parsed,
                  metadataXmlPreview: preview,
                  extractionStatus: "success",
                });
                validationRuleCount += 1;
              } else if (type === "RecordType") {
                const parsed = parseRecordTypeXml(xml, record.fullName);
                await SalesforceRecordTypeMetadata.create({
                  workspaceId: input.job.workspaceId,
                  salesforceConnectionId: input.job.salesforceConnectionId,
                  extractionJobId: input.job._id,
                  snapshotId: input.snapshotId,
                  ...parsed,
                  metadataXmlPreview: preview,
                  extractionStatus: "success",
                });
                recordTypeCount += 1;
              } else {
                const parsed = parseLayoutXml(xml, record.fullName);
                await SalesforcePageLayoutMetadata.create({
                  workspaceId: input.job.workspaceId,
                  salesforceConnectionId: input.job.salesforceConnectionId,
                  extractionJobId: input.job._id,
                  snapshotId: input.snapshotId,
                  ...parsed,
                  metadataXmlPreview: preview,
                  extractionStatus: "success",
                });
                pageLayoutCount += 1;
              }
            } catch (error) {
              supplementFailures += 1;
              input.logger?.warn(
                { type, fullName: record.fullName, error },
                "Failed to persist object supplement metadata component",
              );
            }
          }
        } catch (error) {
          supplementFailures += chunk.length;
          input.logger?.warn(
            { type, chunkSize: chunk.length, error },
            "Metadata API readMetadata chunk failed for object supplements",
          );
        }
      }
    }
  });

  return {
    validationRuleCount,
    recordTypeCount,
    pageLayoutCount,
    supplementFailures,
  };
}