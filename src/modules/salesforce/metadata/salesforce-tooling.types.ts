export type ToolingQueryResponse<T> = {
  totalSize: number;
  done: boolean;
  nextRecordsUrl?: string;
  records: T[];
};

export type ToolingApexClassRecord = {
  Id: string;
  Name: string;
  NamespacePrefix?: string | null;
  ApiVersion: number;
  Status: string;
  LastModifiedDate?: string;
  LastModifiedById?: string;
  Body?: string | null;
  LengthWithoutComments?: number | null;
  IsValid?: boolean | null;
};

export type ToolingApexTriggerRecord = {
  Id: string;
  Name: string;
  TableEnumOrId: string;
  NamespacePrefix?: string | null;
  ApiVersion: number;
  Status: string;
  LastModifiedDate?: string;
  LastModifiedById?: string;
  Body?: string | null;
  LengthWithoutComments?: number | null;
  UsageBeforeInsert?: boolean;
  UsageAfterInsert?: boolean;
  UsageBeforeUpdate?: boolean;
  UsageAfterUpdate?: boolean;
  UsageBeforeDelete?: boolean;
  UsageAfterDelete?: boolean;
  UsageAfterUndelete?: boolean;
};

export type ToolingFlowDefinitionEntityRecord = {
  Id: string;
  DeveloperName: string;
  NamespacePrefix?: string | null;
  ActiveVersionId?: string | null;
  LatestVersionId?: string | null;
};

export type ToolingFlowDefinitionRecord = {
  DurableId: string;
  ApiName: string;
  Label: string;
  Description?: string | null;
  ProcessType: string;
  TriggerType?: string | null;
  TriggerObjectOrEventLabel?: string | null;
  NamespacePrefix?: string | null;
  ActiveVersionId?: string | null;
  LatestVersionId?: string | null;
  IsActive?: boolean;
  LastModifiedDate?: string;
  LastModifiedById?: string;
};

export type ToolingFlowVersionRecord = {
  Id: string;
  DefinitionId: string;
  MasterLabel?: string;
  ApiName?: string;
  VersionNumber: number;
  Status: string;
  Description?: string | null;
  ProcessType: string;
  Metadata?: string | Record<string, unknown> | null;
  RunInMode?: string | null;
  TriggerObjectOrEventId?: string | null;
  TriggerType?: string | null;
  CreatedDate?: string;
  LastModifiedDate?: string;
  LastModifiedById?: string;
};

export type ToolingLwcBundleRecord = {
  Id: string;
  DeveloperName: string;
  MasterLabel: string;
  NamespacePrefix?: string | null;
  ApiVersion: number;
  IsExposed?: boolean | null;
  LastModifiedDate?: string;
};

export type ToolingLwcResourceRecord = {
  Id: string;
  LightningComponentBundleId: string;
  FilePath: string;
  Format: string;
  Source?: string | null;
};