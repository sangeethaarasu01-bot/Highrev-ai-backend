import { describe, expect, it } from "vitest";
import { parseObjectDescribe } from "../src/modules/salesforce/metadata/metadata-parser.js";
import type { SfObjectDescribeResponse } from "../src/modules/salesforce/metadata/salesforce-rest.types.js";

const describeFixture: SfObjectDescribeResponse = {
  name: "Account",
  label: "Account",
  custom: false,
  queryable: true,
  searchable: true,
  createable: true,
  updateable: true,
  deletable: true,
  retrieveable: true,
  fields: [
    {
      name: "ParentId",
      label: "Parent",
      type: "reference",
      referenceTo: ["Account"],
      relationshipName: "Parent",
      cascadeDelete: true,
      relationshipOrder: 0,
    },
    {
      name: "OwnerId",
      label: "Owner",
      type: "reference",
      referenceTo: ["User"],
      relationshipName: "Owner",
      cascadeDelete: false,
      relationshipOrder: null,
    },
  ],
  childRelationships: [
    {
      childSObject: "Contact",
      field: "AccountId",
      relationshipName: "Contacts",
    },
  ],
};

describe("metadata parser", () => {
  it("extracts master-detail and lookup relationships", () => {
    const parsed = parseObjectDescribe(describeFixture);
    const masterDetail = parsed.relationships.find(
      (relationship) =>
        relationship.relationshipType === "master_detail" &&
        relationship.sourceField === "ParentId",
    );
    const lookup = parsed.relationships.find(
      (relationship) =>
        relationship.relationshipType === "lookup" &&
        relationship.sourceField === "OwnerId",
    );

    expect(masterDetail).toBeTruthy();
    expect(lookup).toBeTruthy();
    expect(
      parsed.relationships.some(
        (relationship) => relationship.relationshipType === "child_relationship",
      ),
    ).toBe(true);
  });
});