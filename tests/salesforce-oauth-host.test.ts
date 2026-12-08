import { describe, expect, it } from "vitest";
import {
  assertSalesforceEnvironmentMatchesInstanceUrl,
  inferSalesforceEnvironmentFromInstanceUrl,
  resolveSalesforceOAuthHost,
  salesforceOAuthLoginHost,
} from "../src/modules/salesforce/salesforce-oauth-host.js";
import { AppError } from "../src/middleware/error-handler.js";

describe("salesforce OAuth hosts", () => {
  it("uses standard login hosts by environment", () => {
    expect(salesforceOAuthLoginHost("sandbox")).toBe(
      "https://test.salesforce.com",
    );
    expect(salesforceOAuthLoginHost("production")).toBe(
      "https://login.salesforce.com",
    );
  });

  it("infers sandbox from common sandbox URLs", () => {
    expect(
      inferSalesforceEnvironmentFromInstanceUrl(
        "https://acme--dev.sandbox.my.salesforce.com",
      ),
    ).toBe("sandbox");
    expect(
      inferSalesforceEnvironmentFromInstanceUrl("https://test.salesforce.com"),
    ).toBe("sandbox");
  });

  it("uses My Domain OAuth host for OrgFarm / Developer Edition URLs", () => {
    const instanceUrl =
      "https://orgfarm-7efe65c98a-dev-ed.develop.my.salesforce.com";
    expect(resolveSalesforceOAuthHost("production", instanceUrl)).toBe(
      "https://orgfarm-7efe65c98a-dev-ed.develop.my.salesforce.com",
    );
  });

  it("rejects environment mismatch before OAuth redirect", () => {
    expect(() =>
      assertSalesforceEnvironmentMatchesInstanceUrl(
        "production",
        "https://acme--dev.sandbox.my.salesforce.com",
      ),
    ).toThrow(AppError);
  });
});