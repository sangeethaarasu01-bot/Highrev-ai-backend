export type SecurityQueryResponse<T> = {
  totalSize: number;
  done: boolean;
  nextRecordsUrl?: string;
  records: T[];
};

export type ToolingPermissionSetRecord = {
  Id: string;
  Name: string;
  Label: string;
  Description?: string | null;
  NamespacePrefix?: string | null;
  IsOwnedByProfile: boolean;
  ProfileId?: string | null;
  Type?: string | null;
  LicenseId?: string | null;
  License?: { Name?: string } | null;
  [permissionField: `Permissions${string}`]: boolean | undefined;
};

export type ToolingPermissionSetGroupRecord = {
  Id: string;
  DeveloperName: string;
  MasterLabel: string;
  Description?: string | null;
  NamespacePrefix?: string | null;
  Status?: string | null;
  MutingPermissionSetId?: string | null;
  MutingPermissionSet?: { DeveloperName?: string } | null;
};

export type ToolingPermissionSetGroupComponentRecord = {
  Id: string;
  PermissionSetGroupId: string;
  PermissionSetId: string;
  PermissionSet?: {
    Name?: string;
    NamespacePrefix?: string | null;
  } | null;
};

export type ToolingObjectPermissionRecord = {
  Id: string;
  ParentId: string;
  SobjectType: string;
  PermissionsRead: boolean;
  PermissionsCreate: boolean;
  PermissionsEdit: boolean;
  PermissionsDelete: boolean;
  PermissionsViewAllRecords: boolean;
  PermissionsModifyAllRecords: boolean;
};

export type ToolingFieldPermissionRecord = {
  Id: string;
  ParentId: string;
  SobjectType: string;
  Field: string;
  PermissionsRead: boolean;
  PermissionsEdit: boolean;
};

export type ToolingSetupEntityAccessRecord = {
  Id: string;
  ParentId: string;
  SetupEntityId: string;
  SetupEntityType: string;
  SetupEntity?: {
    Name?: string;
    NamespacePrefix?: string | null;
  } | null;
};

export type MetadataListItem = {
  fullName: string;
  type: string;
  fileName?: string;
};

export type MetadataReadRecord = {
  fullName: string;
  content: string;
  type?: string;
};