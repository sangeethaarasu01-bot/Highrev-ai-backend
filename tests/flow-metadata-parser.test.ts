import { describe, expect, it } from "vitest";
import {
  parseFlowMetadataContent,
  parseFlowMetadataObject,
} from "../src/modules/salesforce/metadata/flow-metadata-parser.js";
import { recordTriggeredMetadata } from "./salesforce-metadata-mock-tooling.js";

describe("flow metadata parser", () => {
  it("extracts elements, connections, and Apex references", () => {
    const parsed = parseFlowMetadataObject(recordTriggeredMetadata, "json");
    expect(parsed.processType).toBe("AutoLaunchedFlow");
    expect(parsed.invokedApexClasses).toContain("AccountApexHandler");
    expect(parsed.subflowReferences).toContain("Enrich_Account_Subflow");
    expect(parsed.elements.some((item) => item.elementType === "decision")).toBe(
      true,
    );
    expect(
      parsed.connections.some(
        (item) =>
          item.connectorType === "outcome" &&
          item.outcomeName === "Enterprise",
      ),
    ).toBe(true);
  });

  it("parses basic Flow XML markers", () => {
    const xml = `<?xml version="1.0"?><Flow><fullName>Xml_Flow</fullName><processType>AutoLaunchedFlow</processType><apiVersion>59</apiVersion><label>XML Flow</label><name>Start_Node</name></Flow>`;
    const parsed = parseFlowMetadataContent(xml, "xml");
    expect(parsed.fullName).toBe("Xml_Flow");
    expect(parsed.processType).toBe("AutoLaunchedFlow");
    expect(parsed.rawFormat).toBe("xml");
    expect(parsed.elements.length).toBeGreaterThan(0);
  });
});