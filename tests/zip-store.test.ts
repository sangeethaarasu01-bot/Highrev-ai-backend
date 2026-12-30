import { describe, expect, it } from "vitest";
import { createStoreZip } from "../src/modules/code-generation/zip-store.js";

describe("store ZIP", () => {
  it("builds a Salesforce-compatible uncompressed ZIP without exposing filesystem paths", () => {
    const zip = createStoreZip([
      { path: "manifest/package.xml", content: "<Package/>" },
      { path: "force-app/main/default/classes/Demo.cls", content: "public class Demo {}" },
    ]);
    expect(zip.subarray(0, 2).toString("utf8")).toBe("PK");
    expect(zip.toString("utf8")).toContain("manifest/package.xml");
    expect(zip.toString("utf8")).toContain("Demo.cls");
    expect(zip.toString("utf8")).not.toContain("C:\\");
    expect(zip.toString("utf8")).not.toContain("/Users/");
  });
});
