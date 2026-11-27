export type SfGlobalDescribeSObject = {
  name: string;
  label: string;
  custom: boolean;
  queryable: boolean;
  searchable: boolean;
  createable: boolean;
  updateable: boolean;
  deletable: boolean;
  retrieveable: boolean;
  keyPrefix?: string;
};

export type SfGlobalDescribeResponse = {
  sobjects: SfGlobalDescribeSObject[];
};

export type SfPicklistValue = {
  value: string;
  active?: boolean;
  defaultValue?: boolean;
};

export type SfFieldDescribe = {
  name: string;
  label: string;
  type: string;
  length?: number;
  precision?: number;
  scale?: number;
  nillable?: boolean;
  unique?: boolean;
  externalId?: boolean;
  defaultValue?: unknown;
  picklistValues?: SfPicklistValue[];
  referenceTo?: string[];
  relationshipName?: string;
  relationshipOrder?: number | null;
  cascadeDelete?: boolean;
  idLookup?: boolean;
};

export type SfChildRelationship = {
  childSObject: string;
  field: string;
  relationshipName?: string;
  cascadeDelete?: boolean;
};

export type SfObjectDescribeResponse = {
  name: string;
  label: string;
  labelPlural?: string;
  keyPrefix?: string;
  custom: boolean;
  queryable: boolean;
  searchable: boolean;
  createable: boolean;
  updateable: boolean;
  deletable: boolean;
  retrieveable: boolean;
  fields: SfFieldDescribe[];
  childRelationships?: SfChildRelationship[];
};