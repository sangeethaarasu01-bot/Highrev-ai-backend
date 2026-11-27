import { AppError } from "../src/middleware/error-handler.js";
import type { SalesforceSecurityClient } from "../src/modules/salesforce/metadata/salesforce-security.client.js";
import type {
  MetadataListItem,
  MetadataReadRecord,
  ToolingFieldPermissionRecord,
  ToolingObjectPermissionRecord,
  ToolingPermissionSetGroupComponentRecord,
  ToolingPermissionSetGroupRecord,
  ToolingPermissionSetRecord,
  ToolingSetupEntityAccessRecord,
} from "../src/modules/salesforce/metadata/salesforce-security.types.js";

export type MockSecurityState = {
  emptySecurity?: boolean;
  failPermissionSets?: boolean;
  failGroups?: boolean;
  failMetadataRead?: boolean;
  unauthorizedOnce?: boolean;
  _unauthorizedConsumed?: boolean;
};

const mockPermissionSets: ToolingPermissionSetRecord[] = [
  {
    Id: "0PSMOCKPROF0001",
    Name: "Standard_User",
    Label: "Standard User",
    Description: "Standard user profile shell",
    IsOwnedByProfile: true,
    ProfileId: "00eMOCKPROF00001",
    Type: "Profile",
    License: { Name: "Salesforce" },
    PermissionsApiEnabled: true,
    PermissionsViewSetup: true,
    PermissionsCustomizeApplication: false,
  },
  {
    Id: "0PSMOCKSET00002",
    Name: "pkg__Elevated_Access",
    Label: "Elevated Access",
    Description: "Custom permission set",
    NamespacePrefix: "pkg",
    IsOwnedByProfile: false,
    Type: "Regular",
    License: { Name: "Salesforce" },
    PermissionsApiEnabled: true,
    PermissionsModifyAllData: false,
    PermissionsAuthorApex: true,
    PermissionsManageProfilesAndPermissionSets: false,
  },
];

const mockGroups: ToolingPermissionSetGroupRecord[] = [
  {
    Id: "0PGMOCKGROUP001",
    DeveloperName: "Sales_Operations",
    MasterLabel: "Sales Operations",
    Description: "Bundle for sales ops",
    Status: "Active",
    MutingPermissionSetId: "0PSMOCKMUTE0001",
    MutingPermissionSet: { DeveloperName: "Sales_Operations_Muted" },
  },
];

const mockGroupComponents: ToolingPermissionSetGroupComponentRecord[] = [
  {
    Id: "0PCMOCKELEM0001",
    PermissionSetGroupId: "0PGMOCKGROUP001",
    PermissionSetId: "0PSMOCKSET00002",
    PermissionSet: { Name: "pkg__Elevated_Access", NamespacePrefix: "pkg" },
  },
];

const mockObjectPermissions: ToolingObjectPermissionRecord[] = [
  {
    Id: "0VrMOCKOBJ001",
    ParentId: "0PSMOCKPROF0001",
    SobjectType: "Account",
    PermissionsRead: true,
    PermissionsCreate: true,
    PermissionsEdit: true,
    PermissionsDelete: false,
    PermissionsViewAllRecords: false,
    PermissionsModifyAllRecords: false,
  },
  {
    Id: "0VrMOCKOBJ002",
    ParentId: "0PSMOCKSET00002",
    SobjectType: "Account",
    PermissionsRead: true,
    PermissionsCreate: false,
    PermissionsEdit: true,
    PermissionsDelete: false,
    PermissionsViewAllRecords: true,
    PermissionsModifyAllRecords: false,
  },
];

const mockFieldPermissions: ToolingFieldPermissionRecord[] = [
  {
    Id: "0VpMOCKFLD001",
    ParentId: "0PSMOCKPROF0001",
    SobjectType: "Account",
    Field: "Account.AnnualRevenue",
    PermissionsRead: true,
    PermissionsEdit: false,
  },
  {
    Id: "0VpMOCKFLD002",
    ParentId: "0PSMOCKSET00002",
    SobjectType: "Account",
    Field: "Account.AnnualRevenue",
    PermissionsRead: true,
    PermissionsEdit: true,
  },
];

const mockSetupEntityAccess: ToolingSetupEntityAccessRecord[] = [
  {
    Id: "0JAMOCKACC001",
    ParentId: "0PSMOCKPROF0001",
    SetupEntityId: "01pMOCKAPEX0001",
    SetupEntityType: "ApexClass",
    SetupEntity: { Name: "AccountService", NamespacePrefix: null },
  },
  {
    Id: "0JAMOCKACC002",
    ParentId: "0PSMOCKSET00002",
    SetupEntityId: "066MOCKVF00001",
    SetupEntityType: "VisualforcePage",
    SetupEntity: { Name: "AccountConsole", NamespacePrefix: "pkg" },
  },
];

function guard(state: MockSecurityState) {
  if (state.unauthorizedOnce && !state._unauthorizedConsumed) {
    state._unauthorizedConsumed = true;
    throw new AppError("Session expired", 401);
  }
}

export function createMockSalesforceSecurityClient(
  state: MockSecurityState = {},
): SalesforceSecurityClient {
  return {
    async queryAllPermissionSets() {
      guard(state);
      if (state.failPermissionSets) {
        throw new AppError("PermissionSet query failed", 502);
      }
      if (state.emptySecurity) {
        return [];
      }
      return mockPermissionSets;
    },
    async queryAllPermissionSetGroups() {
      guard(state);
      if (state.failGroups) {
        throw new AppError("PermissionSetGroup query failed", 502);
      }
      if (state.emptySecurity) {
        return [];
      }
      return mockGroups;
    },
    async queryAllPermissionSetGroupComponents() {
      guard(state);
      if (state.emptySecurity) {
        return [];
      }
      return mockGroupComponents;
    },
    async queryAllObjectPermissions() {
      guard(state);
      if (state.emptySecurity) {
        return [];
      }
      return mockObjectPermissions;
    },
    async queryAllFieldPermissions() {
      guard(state);
      if (state.emptySecurity) {
        return [];
      }
      return mockFieldPermissions;
    },
    async queryAllSetupEntityAccess() {
      guard(state);
      if (state.emptySecurity) {
        return [];
      }
      return mockSetupEntityAccess;
    },
    async listMetadata(types) {
      guard(state);
      return types.flatMap((type) =>
        type === "Profile"
          ? [{ fullName: "Standard_User", type: "Profile" } satisfies MetadataListItem]
          : [],
      );
    },
    async readMetadata(type, fullNames) {
      guard(state);
      if (state.failMetadataRead) {
        throw new AppError("Metadata API read failed", 403);
      }
      if (type !== "Profile") {
        return [];
      }
      return fullNames.map(
        (fullName): MetadataReadRecord => ({
          fullName,
          content: `<?xml version="1.0"?><Profile><fullName>${fullName}</fullName><userLicense>Salesforce</userLicense><loginIpRanges><startAddress>10.0.0.0</startAddress><endAddress>10.0.0.255</endAddress></loginIpRanges></Profile>`,
        }),
      );
    },
  };
}

export {
  mockPermissionSets,
  mockObjectPermissions,
  mockSetupEntityAccess,
};