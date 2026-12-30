import { AppError } from "../../middleware/error-handler.js";
import type { DeploymentProgress } from "./deployment.types.js";
import { child, childrenNamed, childText, escapeXml, METADATA_NS, parseXml, type XmlNode } from "./xml.js";

export type RemoteProblem = { component: string; fileName?: string; message: string; line?: number };

export type RemoteDeployStatus = DeploymentProgress & {
  done: boolean;
  success: boolean;
  status: string;
  errorMessage?: string;
  problems: RemoteProblem[];
};

export type SalesforceDeployClient = {
  /** Starts a Metadata API deployment and returns its id. checkOnly validates without saving. */
  deploy(zip: Buffer, options: { checkOnly: boolean; tests: string[] }): Promise<string>;
  checkStatus(id: string, includeDetails: boolean): Promise<RemoteDeployStatus>;
};

export type SalesforceDeployClientFactory = (input: {
  instanceUrl: string;
  accessToken: string;
}) => SalesforceDeployClient;

const tag = (name: string, value: string | boolean) => `<met:${name}>${escapeXml(String(value))}</met:${name}>`;
const count = (node: XmlNode, name: string) => Number(childText(node, name)) || 0;

export function parseDeployResult(result: XmlNode): RemoteDeployStatus {
  const details = child(result, "details");
  const testResult = child(details, "runTestResult");
  const problems: RemoteProblem[] = [
    ...childrenNamed(details, "componentFailures").map((item) => ({
      component: childText(item, "fullName") || childText(item, "fileName") || "Package",
      fileName: childText(item, "fileName") || undefined,
      message: childText(item, "problem") || "Salesforce rejected this component.",
      line: count(item, "lineNumber") || undefined,
    })),
    ...childrenNamed(testResult, "failures").map((item) => ({
      component: childText(item, "name") || "Apex test",
      message: [`Test ${childText(item, "methodName")} failed: ${childText(item, "message")}`, childText(item, "stackTrace")]
        .filter(Boolean)
        .join("\n"),
    })),
    ...childrenNamed(testResult, "codeCoverageWarnings").map((item) => ({
      component: childText(item, "name") || "Code coverage",
      message: childText(item, "message") || "Code coverage is too low.",
    })),
  ];
  const status = childText(result, "status");
  return {
    done: childText(result, "done") === "true",
    success: childText(result, "success") === "true" && status === "Succeeded",
    status,
    errorMessage: childText(result, "errorMessage") || undefined,
    componentsDone: count(result, "numberComponentsDeployed"),
    componentsTotal: count(result, "numberComponentsTotal"),
    testsDone: count(result, "numberTestsCompleted"),
    testsTotal: count(result, "numberTestsTotal"),
    problems,
  };
}

export function createSalesforceDeployClient(input: {
  instanceUrl: string;
  accessToken: string;
  apiVersion: string;
}): SalesforceDeployClient {
  const url = `${input.instanceUrl.replace(/\/$/, "")}/services/Soap/m/${input.apiVersion}`;

  async function call(action: string, body: string): Promise<XmlNode> {
    const envelope =
      `<?xml version="1.0" encoding="utf-8"?>` +
      `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:met="${METADATA_NS}">` +
      `<soapenv:Header><met:SessionHeader>${tag("sessionId", input.accessToken)}</met:SessionHeader></soapenv:Header>` +
      `<soapenv:Body><met:${action}>${body}</met:${action}></soapenv:Body></soapenv:Envelope>`;

    let response: Response;
    let text: string;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "text/xml; charset=UTF-8", SOAPAction: '""' },
        body: envelope,
        redirect: "error",
        signal: AbortSignal.timeout(120_000),
      });
      text = await response.text();
    } catch {
      throw new AppError("Could not reach Salesforce. Please try again.", 503);
    }

    let soapBody: XmlNode | undefined;
    try {
      soapBody = child(parseXml(text), "Body");
    } catch {
      soapBody = undefined;
    }
    const fault = child(soapBody, "Fault");
    if (fault) {
      const code = childText(fault, "faultcode");
      const message = childText(fault, "faultstring") || "Salesforce rejected the request.";
      if (/INVALID_SESSION_ID/.test(`${code} ${message}`)) {
        throw new AppError("The Salesforce session has expired. Reconnect the org and try again.", 401);
      }
      if (/INSUFFICIENT_ACCESS/.test(`${code} ${message}`)) {
        throw new AppError(
          `The connected Salesforce user cannot deploy metadata. They need the "Modify Metadata Through Metadata API Functions" permission. (${message})`,
          403,
        );
      }
      throw new AppError(message, 400);
    }
    if (response.status === 401) {
      throw new AppError("The Salesforce session has expired. Reconnect the org and try again.", 401);
    }
    const result = child(child(soapBody, `${action}Response`), "result");
    if (!response.ok || !result) {
      throw new AppError(`Salesforce Metadata API returned an unexpected response (${response.status}).`, 502);
    }
    return result;
  }

  return {
    async deploy(zip, { checkOnly, tests }) {
      const options = [
        tag("checkOnly", checkOnly),
        tag("rollbackOnError", true),
        ...tests.map((name) => tag("runTests", name)),
        tag("singlePackage", true),
        tests.length > 0 ? tag("testLevel", "RunSpecifiedTests") : "",
      ].join("");
      const result = await call(
        "deploy",
        `<met:ZipFile>${zip.toString("base64")}</met:ZipFile><met:DeployOptions>${options}</met:DeployOptions>`,
      );
      const id = childText(result, "id");
      if (!id) throw new AppError("Salesforce did not return a deployment id.", 502);
      return id;
    },
    async checkStatus(id, includeDetails) {
      return parseDeployResult(
        await call("checkDeployStatus", tag("asyncProcessId", id) + tag("includeDetails", includeDetails)),
      );
    },
  };
}
