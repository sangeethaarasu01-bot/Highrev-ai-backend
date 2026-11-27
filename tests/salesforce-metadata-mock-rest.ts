import { AppError } from "../src/middleware/error-handler.js";
import type { SalesforceRestClient } from "../src/modules/salesforce/metadata/salesforce-rest.client.js";
import type {
  SfGlobalDescribeResponse,
  SfObjectDescribeResponse,
} from "../src/modules/salesforce/metadata/salesforce-rest.types.js";

export type MockRestState = {
  failGlobalDescribe?: boolean;
  failObject?: string;
  rateLimited?: boolean;
  unauthorizedOnce?: boolean;
};

const accountDescribe: SfObjectDescribeResponse = {
  name: "Account",
  label: "Account",
  labelPlural: "Accounts",
  keyPrefix: "001",
  custom: false,
  queryable: true,
  searchable: true,
  createable: true,
  updateable: true,
  deletable: true,
  retrieveable: true,
  fields: [
    {
      name: "Name",
      label: "Account Name",
      type: "string",
      length: 255,
      nillable: false,
      unique: false,
    },
    {
      name: "OwnerId",
      label: "Owner ID",
      type: "reference",
      referenceTo: ["User"],
      relationshipName: "Owner",
      nillable: false,
      cascadeDelete: false,
      relationshipOrder: null,
    },
    {
      name: "ParentId",
      label: "Parent Account ID",
      type: "reference",
      referenceTo: ["Account"],
      relationshipName: "Parent",
      nillable: true,
      cascadeDelete: true,
      relationshipOrder: 0,
    },
  ],
  childRelationships: [
    {
      childSObject: "Contact",
      field: "AccountId",
      relationshipName: "Contacts",
      cascadeDelete: false,
    },
  ],
};

const customDescribe: SfObjectDescribeResponse = {
  name: "Invoice__c",
  label: "Invoice",
  labelPlural: "Invoices",
  keyPrefix: "a01",
  custom: true,
  queryable: true,
  searchable: false,
  createable: true,
  updateable: true,
  deletable: true,
  retrieveable: true,
  fields: [
    {
      name: "Name",
      label: "Invoice Number",
      type: "string",
      nillable: false,
    },
    {
      name: "Account__c",
      label: "Account",
      type: "reference",
      referenceTo: ["Account"],
      relationshipName: "Account__r",
      nillable: true,
      cascadeDelete: false,
      relationshipOrder: null,
    },
  ],
  childRelationships: [],
};

const globalDescribe: SfGlobalDescribeResponse = {
  sobjects: [
    {
      name: "Account",
      label: "Account",
      custom: false,
      queryable: true,
      searchable: true,
      createable: true,
      updateable: true,
      deletable: true,
      retrieveable: true,
      keyPrefix: "001",
    },
    {
      name: "Invoice__c",
      label: "Invoice",
      custom: true,
      queryable: true,
      searchable: false,
      createable: true,
      updateable: true,
      deletable: true,
      retrieveable: true,
      keyPrefix: "a01",
    },
    {
      name: "Broken__c",
      label: "Broken",
      custom: true,
      queryable: true,
      searchable: false,
      createable: true,
      updateable: true,
      deletable: true,
      retrieveable: true,
    },
  ],
};

export function createMockSalesforceRestClient(
  state: MockRestState = {},
): SalesforceRestClient {
  let unauthorizedConsumed = false;

  return {
    async globalDescribe() {
      if (state.failGlobalDescribe) {
        throw new AppError("Global describe failed", 503);
      }
      if (state.rateLimited) {
        throw new AppError("Rate limited", 429);
      }
      if (state.unauthorizedOnce && !unauthorizedConsumed) {
        unauthorizedConsumed = true;
        throw new AppError("Session expired", 401);
      }
      return globalDescribe;
    },

    async describeObject(objectApiName: string) {
      if (state.unauthorizedOnce && !unauthorizedConsumed) {
        unauthorizedConsumed = true;
        throw new AppError("Session expired", 401);
      }
      if (state.rateLimited) {
        throw new AppError("Rate limited", 429);
      }
      if (state.failObject === objectApiName || objectApiName === "Broken__c") {
        throw new AppError("Object describe failed", 502);
      }
      if (objectApiName === "Account") {
        return accountDescribe;
      }
      if (objectApiName === "Invoice__c") {
        return customDescribe;
      }
      throw new AppError("Unknown object", 404);
    },
  };
}