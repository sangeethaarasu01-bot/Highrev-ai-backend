import { Buffer } from "node:buffer";
import type { SalesforceMetadataApiClient } from "../src/modules/salesforce/metadata/salesforce-metadata-api.client.js";
import type { MetadataListItem, MetadataReadRecord } from "../src/modules/salesforce/metadata/salesforce-security.types.js";

const MOCK_SUPPLEMENT_LIST: MetadataListItem[] = [
  { fullName: "Account.Require_Phone", type: "ValidationRule" },
  { fullName: "Account.Enterprise", type: "RecordType" },
  { fullName: "Account-Account Layout", type: "Layout" },
];

const MOCK_SUPPLEMENT_XML: Record<string, string> = {
  "Account.Require_Phone": `<ValidationRule><active>true</active><errorMessage>Phone required</errorMessage></ValidationRule>`,
  "Account.Enterprise": `<RecordType><label>Enterprise</label><active>true</active></RecordType>`,
  "Account-Account Layout": `<Layout><layoutType>Standard</layoutType></Layout>`,
};

function encodeContent(xml: string): string {
  return Buffer.from(xml, "utf8").toString("base64");
}

export function createMockSalesforceMetadataApiClient(): SalesforceMetadataApiClient {
  return {
    async listMetadata(types) {
      return MOCK_SUPPLEMENT_LIST.filter((item) => types.includes(item.type));
    },
    async readMetadata(type, fullNames) {
      return fullNames
        .map((fullName) => {
          const xml = MOCK_SUPPLEMENT_XML[fullName];
          if (!xml) {
            return null;
          }
          return {
            fullName,
            type,
            content: encodeContent(xml),
          } satisfies MetadataReadRecord;
        })
        .filter((record): record is MetadataReadRecord => record !== null);
    },
    async readFlowMetadata() {
      return [];
    },
  };
}