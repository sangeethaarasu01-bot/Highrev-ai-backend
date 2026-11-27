import type { SalesforceRelationshipType } from "./models/salesforce-relationship-metadata.model.js";
import type {
  SfFieldDescribe,
  SfGlobalDescribeSObject,
  SfObjectDescribeResponse,
} from "./salesforce-rest.types.js";

export type ParsedObjectMetadata = {
  apiName: string;
  label: string;
  pluralLabel?: string;
  keyPrefix?: string;
  custom: boolean;
  queryable: boolean;
  searchable: boolean;
  createable: boolean;
  updateable: boolean;
  deletable: boolean;
  retrieveable: boolean;
};

export type ParsedFieldMetadata = {
  objectApiName: string;
  apiName: string;
  label: string;
  dataType: string;
  length?: number;
  precision?: number;
  scale?: number;
  required: boolean;
  nullable: boolean;
  unique: boolean;
  externalId: boolean;
  indexed: boolean;
  defaultValue?: string;
  picklistValues: string[];
  referenceTargets: string[];
  relationshipName?: string;
};

export type ParsedRelationshipMetadata = {
  sourceObject: string;
  sourceField?: string;
  targetObject: string;
  relationshipType: SalesforceRelationshipType;
  relationshipName: string;
  referenceTargets: string[];
  childObject?: string;
  childField?: string;
  cascadeDelete?: boolean;
};

export function parseGlobalObjectSummary(
  objectSummary: SfGlobalDescribeSObject,
): ParsedObjectMetadata {
  return {
    apiName: objectSummary.name,
    label: objectSummary.label,
    custom: objectSummary.custom,
    queryable: objectSummary.queryable,
    searchable: objectSummary.searchable,
    createable: objectSummary.createable,
    updateable: objectSummary.updateable,
    deletable: objectSummary.deletable,
    retrieveable: objectSummary.retrieveable,
    keyPrefix: objectSummary.keyPrefix,
  };
}

export function parseObjectDescribe(
  describe: SfObjectDescribeResponse,
): {
  object: ParsedObjectMetadata;
  fields: ParsedFieldMetadata[];
  relationships: ParsedRelationshipMetadata[];
} {
  const object: ParsedObjectMetadata = {
    apiName: describe.name,
    label: describe.label,
    pluralLabel: describe.labelPlural,
    keyPrefix: describe.keyPrefix,
    custom: describe.custom,
    queryable: describe.queryable,
    searchable: describe.searchable,
    createable: describe.createable,
    updateable: describe.updateable,
    deletable: describe.deletable,
    retrieveable: describe.retrieveable,
  };

  const fields = describe.fields.map((field) => parseField(describe.name, field));
  const relationships = [
    ...fields
      .filter((field) => field.referenceTargets.length > 0)
      .map((field) =>
        toReferenceRelationship(
          describe.name,
          describe.fields.find((item) => item.name === field.apiName)!,
        ),
      ),
    ...(describe.childRelationships ?? []).map((child) =>
      parseChildRelationship(describe.name, child),
    ),
  ];

  return { object, fields, relationships };
}

function parseField(
  objectApiName: string,
  field: SfFieldDescribe,
): ParsedFieldMetadata {
  const picklistValues =
    field.picklistValues
      ?.filter((entry) => entry.active !== false)
      .map((entry) => entry.value) ?? [];

  return {
    objectApiName,
    apiName: field.name,
    label: field.label,
    dataType: field.type,
    length: field.length,
    precision: field.precision,
    scale: field.scale,
    required: field.nillable === false,
    nullable: field.nillable !== false,
    unique: field.unique === true,
    externalId: field.externalId === true,
    indexed: field.idLookup === true || field.unique === true,
    defaultValue:
      field.defaultValue === undefined || field.defaultValue === null
        ? undefined
        : String(field.defaultValue),
    picklistValues,
    referenceTargets: field.referenceTo ?? [],
    relationshipName: field.relationshipName,
  };
}

function toReferenceRelationship(
  sourceObject: string,
  field: SfFieldDescribe,
): ParsedRelationshipMetadata {
  const relationshipType = resolveReferenceRelationshipType(field);
  const targetObject = field.referenceTo?.[0] ?? "Unknown";

  return {
    sourceObject,
    sourceField: field.name,
    targetObject,
    relationshipType,
    relationshipName: field.relationshipName ?? `${sourceObject}.${field.name}`,
    referenceTargets: field.referenceTo ?? [],
    cascadeDelete: field.cascadeDelete,
  };
}

function resolveReferenceRelationshipType(
  field: SfFieldDescribe,
): SalesforceRelationshipType {
  if (
    field.type.toLowerCase() === "reference" &&
    field.cascadeDelete === true &&
    field.relationshipOrder !== null &&
    field.relationshipOrder !== undefined
  ) {
    return "master_detail";
  }
  if (field.type.toLowerCase() === "reference") {
    return "lookup";
  }
  return "lookup";
}

function parseChildRelationship(
  parentObject: string,
  child: {
    childSObject: string;
    field: string;
    relationshipName?: string;
    cascadeDelete?: boolean;
  },
): ParsedRelationshipMetadata {
  return {
    sourceObject: parentObject,
    targetObject: child.childSObject,
    relationshipType: "child_relationship",
    relationshipName:
      child.relationshipName ?? `${parentObject}.children.${child.childSObject}`,
    referenceTargets: [child.childSObject],
    childObject: child.childSObject,
    childField: child.field,
    cascadeDelete: child.cascadeDelete,
  };
}