import { AppError } from "../src/middleware/error-handler.js";
import type { SalesforceToolingClient } from "../src/modules/salesforce/metadata/salesforce-tooling.client.js";
import type {
  ToolingApexClassRecord,
  ToolingApexTriggerRecord,
  ToolingFlowDefinitionEntityRecord,
  ToolingFlowDefinitionRecord,
  ToolingFlowVersionRecord,
  ToolingLwcBundleRecord,
  ToolingLwcResourceRecord,
} from "../src/modules/salesforce/metadata/salesforce-tooling.types.js";

export type MockToolingState = {
  failApexClasses?: boolean;
  failApexTriggers?: boolean;
  rateLimited?: boolean;
  unauthorizedOnce?: boolean;
  emptyApex?: boolean;
  failFlowDefinitions?: boolean;
  failFlowVersions?: boolean;
  emptyFlows?: boolean;
  emptyLwc?: boolean;
  failLwcBundles?: boolean;
  flowDefinitions?: ToolingFlowDefinitionRecord[];
  flowDefinitionEntities?: ToolingFlowDefinitionEntityRecord[];
  flowVersions?: ToolingFlowVersionRecord[];
  /** @internal shared across tooling client instances for a single mock app */
  _unauthorizedConsumed?: boolean;
};

const mockClasses: ToolingApexClassRecord[] = [
  {
    Id: "01pMOCKCLASS0001",
    Name: "AccountService",
    ApiVersion: 59,
    Status: "Active",
    LastModifiedDate: "2026-01-01T00:00:00.000Z",
    LastModifiedById: "005MOCKUSER00001",
    Body: "public with sharing class AccountService {\n  public void run() {}\n}",
    LengthWithoutComments: 48,
    IsValid: true,
  },
  {
    Id: "01pMOCKCLASS0002",
    Name: "ManagedHidden",
    NamespacePrefix: "ns",
    ApiVersion: 58,
    Status: "Active",
    LastModifiedDate: "2026-01-02T00:00:00.000Z",
    LastModifiedById: "005MOCKUSER00001",
    Body: null,
    LengthWithoutComments: 0,
    IsValid: false,
  },
  {
    Id: "01pMOCKCLASS0003",
    Name: "LargeClass",
    ApiVersion: 59,
    Status: "Active",
    Body: "x".repeat(500),
    IsValid: true,
  },
];

const mockLwcBundles: ToolingLwcBundleRecord[] = [
  {
    Id: "0RbMOCKBUNDLE01",
    DeveloperName: "helloWorld",
    MasterLabel: "Hello World",
    ApiVersion: 59,
    IsExposed: true,
    LastModifiedDate: "2026-01-01T00:00:00.000Z",
  },
];

const mockLwcResources: ToolingLwcResourceRecord[] = [
  {
    Id: "0RcMOCKRESOURCE1",
    LightningComponentBundleId: "0RbMOCKBUNDLE01",
    FilePath: "helloWorld.js",
    Format: "js",
    Source: "export default class HelloWorld extends LightningElement {}",
  },
  {
    Id: "0RcMOCKRESOURCE2",
    LightningComponentBundleId: "0RbMOCKBUNDLE01",
    FilePath: "helloWorld.html",
    Format: "html",
    Source: "<template>Hello</template>",
  },
];

const recordTriggeredMetadata = {
  fullName: "Account_After_Save",
  processType: "AutoLaunchedFlow",
  apiVersion: 59,
  description: "Updates enterprise accounts",
  start: {
    name: "Start",
    object: "Account",
    recordTriggerType: "CreateAndUpdate",
    triggerType: "RecordAfterSave",
    filterLogic: "and",
    connector: { targetReference: "Decision_1" },
  },
  decisions: [
    {
      name: "Decision_1",
      label: "Is Enterprise",
      defaultConnector: {
        targetReference: "Update_Account",
        label: "Default Outcome",
      },
      defaultConnectorLabel: "Default Outcome",
      rules: [
        {
          name: "Enterprise",
          connector: {
            targetReference: "Subflow_Enrich",
            label: "Enterprise",
          },
        },
      ],
    },
  ],
  recordUpdates: [
    {
      name: "Update_Account",
      label: "Flag Enterprise",
      object: "Account",
      connector: { targetReference: "Apex_Action" },
    },
  ],
  subflows: [
    {
      name: "Subflow_Enrich",
      flowName: "Enrich_Account_Subflow",
      connector: { targetReference: "Apex_Action" },
    },
  ],
  actionCalls: [
    {
      name: "Apex_Action",
      actionName: "AccountApexHandler",
      actionType: "apex",
    },
  ],
};

const screenFlowMetadata = {
  fullName: "Lead_Intake",
  processType: "Flow",
  apiVersion: 59,
  start: {
    name: "Start",
    connector: { targetReference: "Screen_1" },
  },
  screens: [
    {
      name: "Screen_1",
      label: "Collect Lead",
      connector: { targetReference: "Create_Lead" },
    },
  ],
  recordCreates: [
    {
      name: "Create_Lead",
      object: "Lead",
    },
  ],
};

const scheduledFlowMetadata = {
  fullName: "Nightly_Sync",
  processType: "AutoLaunchedFlow",
  apiVersion: 59,
  start: {
    name: "Start",
    triggerType: "Scheduled",
    scheduledPaths: [
      {
        name: "Daily",
        connector: { targetReference: "Lookup_Accounts" },
      },
    ],
  },
  recordLookups: [
    {
      name: "Lookup_Accounts",
      object: "Account",
    },
  ],
};

const platformEventFlowMetadata = {
  fullName: "Order_Event_Handler",
  processType: "AutoLaunchedFlow",
  apiVersion: 59,
  start: {
    name: "Start",
    object: "Order_Event__e",
    triggerType: "PlatformEvent",
    connector: { targetReference: "Create_Task" },
  },
  recordCreates: [
    {
      name: "Create_Task",
      object: "Task",
    },
  ],
};

export const mockFlowDefinitions: ToolingFlowDefinitionRecord[] = [
  {
    DurableId: "300MOCKDEF00001",
    ApiName: "Account_After_Save",
    Label: "Account After Save",
    Description: "Record-triggered automation",
    ProcessType: "AutoLaunchedFlow",
    TriggerType: "RecordAfterSave",
    TriggerObjectOrEventLabel: "Account",
    ActiveVersionId: "301MOCKFLOW0001",
    LatestVersionId: "301MOCKFLOW0002",
    IsActive: true,
    LastModifiedDate: "2026-01-01T00:00:00.000Z",
    LastModifiedById: "005MOCKUSER00001",
  },
  {
    DurableId: "300MOCKDEF00002",
    ApiName: "Lead_Intake",
    Label: "Lead Intake",
    ProcessType: "Flow",
    ActiveVersionId: "301MOCKFLOW0003",
    LatestVersionId: "301MOCKFLOW0003",
    IsActive: true,
  },
  {
    DurableId: "300MOCKDEF00003",
    ApiName: "Nightly_Sync",
    Label: "Nightly Sync",
    ProcessType: "AutoLaunchedFlow",
    TriggerType: "Scheduled",
    ActiveVersionId: "301MOCKFLOW0004",
    LatestVersionId: "301MOCKFLOW0004",
    IsActive: true,
  },
  {
    DurableId: "300MOCKDEF00004",
    ApiName: "Order_Event_Handler",
    Label: "Order Event Handler",
    ProcessType: "AutoLaunchedFlow",
    TriggerType: "PlatformEvent",
    TriggerObjectOrEventLabel: "Order_Event__e",
    ActiveVersionId: "301MOCKFLOW0005",
    LatestVersionId: "301MOCKFLOW0005",
    IsActive: false,
  },
];

export const mockFlowDefinitionEntities: ToolingFlowDefinitionEntityRecord[] =
  mockFlowDefinitions.map((item) => ({
    Id: item.DurableId,
    DeveloperName: item.ApiName,
    NamespacePrefix: item.NamespacePrefix ?? null,
    ActiveVersionId: item.ActiveVersionId,
    LatestVersionId: item.LatestVersionId,
  }));

export const mockFlowVersions: ToolingFlowVersionRecord[] = [
  {
    Id: "301MOCKFLOW0001",
    DefinitionId: "300MOCKDEF00001",
    VersionNumber: 1,
    Status: "Active",
    ProcessType: "AutoLaunchedFlow",
    Metadata: recordTriggeredMetadata,
    RunInMode: "DefaultMode",
    LastModifiedDate: "2026-01-01T00:00:00.000Z",
    LastModifiedById: "005MOCKUSER00001",
  },
  {
    Id: "301MOCKFLOW0002",
    DefinitionId: "300MOCKDEF00001",
    VersionNumber: 2,
    Status: "Draft",
    ProcessType: "AutoLaunchedFlow",
    Metadata: recordTriggeredMetadata,
    RunInMode: "DefaultMode",
  },
  {
    Id: "301MOCKFLOW0003",
    DefinitionId: "300MOCKDEF00002",
    VersionNumber: 1,
    Status: "Active",
    ProcessType: "Flow",
    Metadata: screenFlowMetadata,
  },
  {
    Id: "301MOCKFLOW0004",
    DefinitionId: "300MOCKDEF00003",
    VersionNumber: 3,
    Status: "Active",
    ProcessType: "AutoLaunchedFlow",
    Metadata: scheduledFlowMetadata,
  },
  {
    Id: "301MOCKFLOW0005",
    DefinitionId: "300MOCKDEF00004",
    VersionNumber: 1,
    Status: "Obsolete",
    ProcessType: "AutoLaunchedFlow",
    Metadata: platformEventFlowMetadata,
  },
];

const mockTriggers: ToolingApexTriggerRecord[] = [
  {
    Id: "01qMOCKTRIG00001",
    Name: "AccountTrigger",
    TableEnumOrId: "Account",
    ApiVersion: 59,
    Status: "Active",
    LastModifiedDate: "2026-01-01T00:00:00.000Z",
    LastModifiedById: "005MOCKUSER00001",
    Body: "trigger AccountTrigger on Account (before insert, after update) {}",
    UsageBeforeInsert: true,
    UsageAfterUpdate: true,
  },
  {
    Id: "01qMOCKTRIG00002",
    Name: "InvoiceTrigger",
    TableEnumOrId: "Invoice__c",
    NamespacePrefix: "pkg",
    ApiVersion: 58,
    Status: "Active",
    Body: "trigger InvoiceTrigger on Invoice__c (after delete, after undelete) {}",
    UsageAfterDelete: true,
    UsageAfterUndelete: true,
  },
];

function guard(state: MockToolingState) {
  if (state.unauthorizedOnce && !state._unauthorizedConsumed) {
    state._unauthorizedConsumed = true;
    throw new AppError("Session expired", 401);
  }
  if (state.rateLimited) {
    throw new AppError("Rate limited", 429);
  }
}

export function createMockSalesforceToolingClient(
  state: MockToolingState = {},
): SalesforceToolingClient {
  return {
    async queryAllApexClasses() {
      guard(state);
      if (state.failApexClasses) {
        throw new AppError("ApexClass query failed", 502);
      }
      if (state.emptyApex) {
        return [];
      }
      return mockClasses;
    },

    async queryAllApexTriggers() {
      guard(state);
      if (state.failApexTriggers) {
        throw new AppError("ApexTrigger query failed", 502);
      }
      if (state.emptyApex) {
        return [];
      }
      return mockTriggers;
    },

    async queryAllFlowDefinitions() {
      guard(state);
      if (state.failFlowDefinitions) {
        throw new AppError("FlowDefinitionView query failed", 502);
      }
      if (state.emptyFlows) {
        return [];
      }
      return state.flowDefinitions ?? mockFlowDefinitions;
    },

    async queryAllFlowDefinitionEntities() {
      guard(state);
      if (state.failFlowDefinitions || state.emptyFlows) {
        return [];
      }
      return state.flowDefinitionEntities ?? mockFlowDefinitionEntities;
    },

    async queryAllFlowVersions() {
      guard(state);
      if (state.failFlowVersions) {
        throw new AppError("Flow query failed", 502);
      }
      if (state.emptyFlows) {
        return [];
      }
      return state.flowVersions ?? mockFlowVersions;
    },

    async queryFlowVersionsByIds(ids: string[]) {
      guard(state);
      if (state.failFlowVersions) {
        throw new AppError("Flow query failed", 502);
      }
      if (state.emptyFlows) {
        return [];
      }
      const source = state.flowVersions ?? mockFlowVersions;
      const wanted = new Set(ids);
      return source.filter((version) => wanted.has(version.Id));
    },

    async queryFlowVersionById(id: string) {
      const versions = await this.queryFlowVersionsByIds([id]);
      return versions[0] ?? null;
    },

    async queryAllLwcBundles() {
      guard(state);
      if (state.failLwcBundles) {
        throw new AppError("LightningComponentBundle query failed", 502);
      }
      if (state.emptyLwc) {
        return [];
      }
      return mockLwcBundles;
    },

    async queryAllLwcResources() {
      guard(state);
      if (state.failLwcBundles) {
        throw new AppError("LightningComponentResource query failed", 502);
      }
      if (state.emptyLwc) {
        return [];
      }
      return mockLwcResources;
    },
  };
}

export { mockClasses, mockTriggers, recordTriggeredMetadata };