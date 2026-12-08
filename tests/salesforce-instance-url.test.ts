import { describe, expect, it } from "vitest";
import { normalizeSalesforceInstanceUrl } from "../src/modules/salesforce/salesforce-instance-url.js";

describe("normalizeSalesforceInstanceUrl", () => {
  it("converts OrgFarm / Lightning browser URL to My Domain", () => {
    expect(
      normalizeSalesforceInstanceUrl(
        "https://orgfarm-7efe65c98a-dev-ed.develop.lightning.force.com/",
      ),
    ).toBe("https://orgfarm-7efe65c98a-dev-ed.develop.my.salesforce.com");
  });

  it("accepts My Domain URLs", () => {
    expect(
      normalizeSalesforceInstanceUrl(
        "https://orgfarm-7efe65c98a-dev-ed.develop.my.salesforce.com",
      ),
    ).toBe("https://orgfarm-7efe65c98a-dev-ed.develop.my.salesforce.com");
  });
});