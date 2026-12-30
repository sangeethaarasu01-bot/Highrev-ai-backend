import { Types } from "mongoose";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { parseEnv } from "../src/config/env.js";
import { AppError } from "../src/middleware/error-handler.js";
import type { ArtifactKind } from "../src/modules/code-generation/code-generation.types.js";
import { ProjectGeneratedArtifact } from "../src/modules/code-generation/models/project-generated-artifact.model.js";
import { fileNameFor, packagePathFor } from "../src/modules/code-generation/salesforce-paths.js";
import { buildDeploymentPackage, type SourceFile } from "../src/modules/deployment/deployment-package.js";
import {
  createSalesforceDeployClient,
  type RemoteDeployStatus,
} from "../src/modules/deployment/salesforce-deploy.client.js";
import { parseXml } from "../src/modules/deployment/xml.js";
import { ProjectTechnicalDesign } from "../src/modules/project-analysis/models/project-technical-design.model.js";
import { ProjectUserStory } from "../src/modules/project-analysis/models/project-user-story.model.js";
import { Project } from "../src/modules/projects/project.model.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { StoryWorkspace } from "../src/modules/story-workspace/story-workspace.model.js";
import { encryptField } from "../src/utils/field-encryption.js";
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from "./db.js";
import { createTestApp, registerAndLogin, withOrigin } from "./helpers.js";
import { createMockSalesforceOAuthClient } from "./salesforce-mock-client.js";

const NS = 'xmlns="http://soap.sforce.com/2006/04/metadata"';

function file(kind: ArtifactKind, apiName: string, content: string, extra: Partial<SourceFile> = {}): SourceFile {
  return {
    id: `${kind}-${apiName}`,
    kind,
    apiName,
    fileName: fileNameFor(kind, apiName),
    packagePath: packagePathFor({ kind, apiName, parentObjectApiName: extra.parentObjectApiName }),
    language: "xml",
    content,
    action: "create",
    status: "draft",
    ...extra,
  };
}

function unzip(zip: Buffer) {
  const out: Record<string, string> = {};
  let offset = 0;
  while (zip.readUInt32LE(offset) === 0x04034b50) {
    const size = zip.readUInt32LE(offset + 18);
    const nameLength = zip.readUInt16LE(offset + 26);
    const start = offset + 30 + nameLength;
    out[zip.toString("utf8", offset + 30, start)] = zip.toString("utf8", start, start + size);
    offset = start + size;
  }
  return out;
}

describe("deployment package", () => {
  it("wraps files in a Metadata API package with a manifest", () => {
    const pkg = buildDeploymentPackage(
      [
        file("apex_class", "Svc", "public class Svc { String s = '}'; }"),
        file("apex_test", "SvcTest", "@IsTest private class SvcTest { @IsTest static void t() {} }"),
        file("apex_trigger", "Trg", "trigger Trg on Account (before insert) {}"),
        file("apex_meta", "Trg", `<ApexTrigger ${NS}><status>Active</status><apiVersion>59.0</apiVersion></ApexTrigger>`, {
          packagePath: "force-app/main/default/triggers/Trg.trigger-meta.xml",
        }),
        file("lwc_js", "card", "export default class Card {}"),
        file("flow_xml", "My_Flow", `<?xml version="1.0"?><Flow ${NS}><label>A &amp; B</label></Flow>`),
        file("custom_object", "Visit__c", `<CustomObject ${NS}><label>Visit</label><sharingModel>ReadWrite</sharingModel></CustomObject>`),
        file("custom_field", "Count__c", "<CustomField><type>Number</type><label>Count</label></CustomField>", {
          parentObjectApiName: "Visit__c",
        }),
        file("validation_rule", "Rule", `<ValidationRule ${NS}><fullName>Rule</fullName><active>true</active></ValidationRule>`, {
          parentObjectApiName: "Account",
        }),
        file("apex_class", "Old", "/* reused */", { action: "reuse" }),
        file("lwc_js", "skipped", "x", { status: "rejected" }),
        file("lwc_html", "skipped", "<template/>"),
      ],
      "59.0",
    );
    expect(pkg.problems).toEqual([]);
    expect(pkg.components.map((c) => `${c.type}:${c.member}`)).toEqual([
      "ApexClass:Svc",
      "ApexClass:SvcTest",
      "ApexTrigger:Trg",
      "CustomField:Visit__c.Count__c",
      "CustomObject:Visit__c",
      "Flow:My_Flow",
      "LightningComponentBundle:card",
      "ValidationRule:Account.Rule",
    ]);
    expect(pkg.packageXml).toContain("<members>Visit__c.Count__c</members>\n        <name>CustomField</name>");
    expect(pkg.packageXml).toContain("<version>59.0</version>");
    expect(pkg.tests).toEqual(["SvcTest"]);

    const zip = unzip(pkg.zip);
    expect(Object.keys(zip).sort()).toEqual([
      "classes/Svc.cls",
      "classes/Svc.cls-meta.xml",
      "classes/SvcTest.cls",
      "classes/SvcTest.cls-meta.xml",
      "flows/My_Flow.flow",
      "lwc/card/card.js",
      "lwc/card/card.js-meta.xml",
      "objects/Account.object",
      "objects/Visit__c.object",
      "package.xml",
      "triggers/Trg.trigger",
      "triggers/Trg.trigger-meta.xml",
    ]);
    expect(zip["package.xml"]).toBe(pkg.packageXml);
    const visit = parseXml(zip["objects/Visit__c.object"]!);
    expect(visit.children.map((c) => c.name)).toEqual(["fields", "label", "sharingModel"]);
    expect(visit.children[0]!.children.map((c) => c.name)).toEqual(["fullName", "label", "type"]);
    expect(zip["objects/Account.object"]).toContain("<validationRules>");
    expect(pkg.locate("zip/objects/Account.object", "Account.Rule")?.id).toBe("validation_rule-Rule");
    expect(pkg.locate("classes/Svc.cls", "Svc")?.id).toBe("apex_class-Svc");
  });

  it("reports local problems", () => {
    const pkg = buildDeploymentPackage(
      [
        file("apex_class", "Svc", "public class Other {\n"),
        file("flow_xml", "F", `<Flow ${NS}>\n<a></Flow>`),
        file("permission_set", "P", "<Profile/>"),
        file("custom_object", "X__c", '<!DOCTYPE a [<!ENTITY b "c">]><CustomObject/>'),
        file("lwc_html", "card", "<template/>"),
      ],
      "59.0",
    );
    expect(pkg.problems.map((p) => p.component).sort()).toEqual(["F", "P", "Svc", "Svc", "X__c", "card"]);
    expect(pkg.problems.find((p) => p.component === "F")?.line).toBe(2);
  });
});

describe("Salesforce deploy client", () => {
  afterEach(() => vi.unstubAllGlobals());
  const client = createSalesforceDeployClient({
    instanceUrl: "https://x.my.salesforce.com/",
    accessToken: "tok",
    apiVersion: "59.0",
  });
  const soap = (body: string) =>
    `<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ${NS}><soapenv:Body>${body}</soapenv:Body></soapenv:Envelope>`;

  it("sends deploy and reads failures", async () => {
    const bodies: string[] = [];
    const replies = [
      soap("<deployResponse><result><done>false</done><id>0Af1</id></result></deployResponse>"),
      soap(`<checkDeployStatusResponse><result><details>
        <componentFailures><fileName>classes/Svc.cls</fileName><fullName>Svc</fullName><lineNumber>3</lineNumber><problem>Bad &lt;x&gt;</problem><success>true</success></componentFailures>
        <runTestResult><codeCoverageWarnings><message>Low</message><name>Svc</name></codeCoverageWarnings><failures><message>Boom</message><methodName>t</methodName><name>SvcTest</name><stackTrace xsi:nil="true"/></failures></runTestResult>
        </details><done>true</done><numberComponentsDeployed>1</numberComponentsDeployed><numberComponentsTotal>2</numberComponentsTotal><status>Failed</status><success>false</success></result></checkDeployStatusResponse>`),
    ];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      expect(url).toBe("https://x.my.salesforce.com/services/Soap/m/59.0");
      bodies.push(String(init.body));
      return new Response(replies.shift());
    });
    expect(await client.deploy(Buffer.from("zip"), { checkOnly: true, tests: ["SvcTest"] })).toBe("0Af1");
    expect(bodies[0]).toContain("<met:sessionId>tok</met:sessionId>");
    expect(bodies[0]).toContain(
      "<met:checkOnly>true</met:checkOnly><met:rollbackOnError>true</met:rollbackOnError><met:runTests>SvcTest</met:runTests><met:singlePackage>true</met:singlePackage><met:testLevel>RunSpecifiedTests</met:testLevel>",
    );
    const status = await client.checkStatus("0Af1", true);
    expect(status).toMatchObject({ done: true, success: false, componentsDone: 1, componentsTotal: 2 });
    expect(status.problems.map((p) => p.message)).toEqual(["Bad <x>", "Test t failed: Boom", "Low"]);
    expect(status.problems[0]!.line).toBe(3);
  });

  it("maps an expired session to 401", async () => {
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response(
          soap("<soapenv:Fault><faultcode>sf:INVALID_SESSION_ID</faultcode><faultstring>INVALID_SESSION_ID</faultstring></soapenv:Fault>"),
          { status: 500 },
        ),
    );
    await expect(client.checkStatus("1", false)).rejects.toMatchObject({ statusCode: 401 });
  });
});

const ok: RemoteDeployStatus = {
  done: true,
  success: true,
  status: "Succeeded",
  componentsDone: 1,
  componentsTotal: 1,
  testsDone: 0,
  testsTotal: 0,
  problems: [],
};
const failed: RemoteDeployStatus = {
  ...ok,
  success: false,
  status: "Failed",
  problems: [{ component: "Svc", fileName: "classes/Svc.cls", message: "Unexpected token", line: 1 }],
};

describe("deployment API", () => {
  let calls: Array<{ checkOnly: boolean; zip: string }> = [];
  let results: RemoteDeployStatus[] = [];
  let expiredToken: string | undefined;

  beforeAll(startMemoryDatabase);
  afterAll(stopMemoryDatabase);
  beforeEach(async () => {
    await clearDatabase();
    calls = [];
    results = [];
    expiredToken = undefined;
  });

  async function setup() {
    const app = createTestApp(() => "connected", {
      salesforceOAuthClient: createMockSalesforceOAuthClient(parseEnv(process.env)),
      claudeClientFactory: () => ({
        analyzeOrganizationMetadata: async () => {
          throw new Error("unused");
        },
        completeJson: async ({ user }) =>
          user.includes("Write the summary document")
            ? JSON.stringify({ document: "## What was built\nA service." })
            : JSON.stringify({ reply: user.includes("Unexpected token") ? "Saw the error" : "No error" }),
      }),
      salesforceDeployClientFactory: ({ accessToken }) => ({
        async deploy(zip, { checkOnly }) {
          if (accessToken === expiredToken) throw new AppError("expired", 401);
          calls.push({ checkOnly, zip: zip.toString("utf8") });
          return String(calls.length - 1);
        },
        async checkStatus(id) {
          return results[Number(id)] ?? ok;
        },
      }),
    });
    const agent = request.agent(app);
    const { fullName } = await registerAndLogin(agent, "dep");
    const workspaceId = (await withOrigin(agent.post("/api/workspaces")).send({ name: "Workspace" })).body.data.workspace.id;
    const userId = (await agent.get("/api/auth/me")).body.data.user.id;
    const project = await Project.create({ projectName: "P", projectPrompt: "Q", status: "active", workspaceId, createdBy: userId, documents: [] });
    const base = { workspaceId, projectId: project._id };
    const story = await ProjectUserStory.create({
      ...base, storyId: "US-001", title: "T", description: "D", userRole: "R", statement: "S",
      acceptanceCriteria: ["A"], priority: "High", status: "approved",
    });
    const design = await ProjectTechnicalDesign.create({
      ...base, userStoryId: story._id, storyId: "US-001", jobId: new Types.ObjectId(), status: "approved", sourceFingerprint: "f",
      result: {
        storyId: "US-001", storyTitle: "T", storyDescription: "D", acceptanceCriteria: ["A"], components: [],
        implementationApproach: { summary: "S", whatNeedsToBeImplemented: "W" }, acceptanceCriteriaMappings: [], missingInformation: {},
      },
    });
    const make = (kind: ArtifactKind, content: string) => {
      return ProjectGeneratedArtifact.create({
        ...base, ...file(kind, "Svc", content), userStoryId: story._id, technicalDesignId: design._id, jobId: new Types.ObjectId(),
        storyId: "US-001", category: "apex", sourceFingerprint: "f",
      });
    };
    const artifact = await make("apex_class", "public class Svc {}");
    await make("apex_meta", `<ApexClass ${NS}><apiVersion>59.0</apiVersion><status>Active</status></ApexClass>`);

    const connect = () => {
      const key = process.env.SALESFORCE_TOKEN_ENCRYPTION_KEY!;
      return SalesforceConnection.create({
        workspaceId, connectedBy: userId, salesforceOrgId: "00D1", salesforceUserId: "0051", organizationName: "Dev",
        username: "a@b.c", instanceUrl: "https://example.my.salesforce.com",
        accessTokenEncrypted: encryptField("token-1", key), refreshTokenEncrypted: encryptField("refresh", key),
        connectionStatus: "active", environment: "sandbox", lastConnectedAt: new Date(),
      });
    };
    const url = (path: string) => `/api/projects/${project.id}/user-stories/${story.id}${path}?workspaceId=${workspaceId}`;
    const get = async () => (await agent.get(url("/deployment"))).body.data.deployment;
    const post = (path: string, body: object = {}) => withOrigin(agent.post(url(path))).send(body);
    const start = async (mode: string) => {
      const now = await get();
      return post("/deployment", { mode, connectionId: now.org?.id ?? "none", fingerprint: now.manifest.fingerprint });
    };
    const settle = async () => {
      for (let i = 0; i < 150; i += 1) {
        const now = await get();
        if (now.latest && now.latest.status !== "running") return now;
        await new Promise((r) => setTimeout(r, 30));
      }
      throw new Error("Deployment did not finish");
    };
    const run = async (mode: string) => {
      expect((await start(mode)).status).toBe(202);
      return (await settle()).latest;
    };
    const workspace = async () => {
      for (let i = 0; i < 150; i += 1) {
        const ws = (await agent.get(url("/workspace"))).body.data.workspace;
        if (ws.tasks.code && ws.tasks.code.status !== "processing") return ws;
        await new Promise((r) => setTimeout(r, 30));
      }
      throw new Error("Task did not finish");
    };
    return { app, agent, url, get, post, start, run, settle, connect, artifact, design, workspace, fullName };
  }

  it("validates before every deployment", async () => {
    const t = await setup();
    expect((await t.get()).org).toBeNull();
    expect((await t.start("validate")).status).toBe(400);
    await t.connect();

    expiredToken = "token-1";
    expect(await t.run("validate")).toMatchObject({ status: "succeeded", mode: "validate", author: t.fullName });
    expect(calls.map((c) => c.checkOnly)).toEqual([true]);

    calls = [];
    results = [failed];
    const blocked = await t.run("deploy");
    expect(blocked).toMatchObject({ status: "failed", phase: "validating" });
    expect(blocked.problems[0]).toMatchObject({ artifactId: String(t.artifact._id), line: 1 });
    expect(calls.map((c) => c.checkOnly)).toEqual([true]);

    await t.post("/workspace/chat", { section: "code", message: "Why?" });
    expect((await t.workspace()).chats.code[1].content).toBe("Saw the error");

    calls = [];
    results = [];
    expect(await t.run("deploy")).toMatchObject({ status: "succeeded", phase: "deploying" });
    expect(calls.map((c) => c.checkOnly)).toEqual([true, false]);
    expect(calls[1]!.zip).toBe(calls[0]!.zip);
    expect(calls[1]!.zip).toContain("package.xml");

    calls = [];
    results = [ok, failed];
    expect(await t.run("deploy")).toMatchObject({ status: "failed", phase: "deploying" });
    expect((await t.get()).history).toHaveLength(4);
  });

  it("guards against stale, concurrent, and invalid requests", async () => {
    const t = await setup();
    await t.connect();
    const before = await t.get();
    const body = { mode: "deploy", connectionId: before.org.id, fingerprint: before.manifest.fingerprint };
    expect((await t.post("/deployment", { ...body, connectionId: "other" })).status).toBe(409);

    results = [{ ...ok, done: false, success: false, status: "InProgress" }];
    const both = await Promise.all([t.post("/deployment", body), t.post("/deployment", body)]);
    expect(both.map((r) => r.status).sort()).toEqual([202, 409]);
    expect((await t.post("/completion", { completed: true })).status).toBe(409);
    results = [];
    await t.settle();

    expect((await t.post("/workspace/document/generate")).status).toBe(202);
    await t.workspace();
    expect((await t.get()).document).toMatchObject({ stale: false });

    await ProjectGeneratedArtifact.updateOne({ _id: t.artifact._id }, { content: "public class Svc {" });
    expect((await t.post("/deployment", body)).status).toBe(409);
    expect((await t.get()).document.stale).toBe(true);
    calls = [];
    expect(await t.run("deploy")).toMatchObject({ status: "failed", phase: "checking" });
    expect(calls).toHaveLength(0);

    const toggle = (included: boolean) =>
      withOrigin(t.agent.patch(t.url(`/deployment/files/${t.artifact.id}`))).send({ included });
    expect((await toggle(false)).body.data.deployment.manifest.components).toHaveLength(0);
    expect((await t.start("validate")).status).toBe(400);
    expect((await toggle(true)).body.data.deployment.manifest.components).toHaveLength(1);

    await StoryWorkspace.updateOne({}, { $set: { "deployment.status": "running", "deployment.phase": "deploying" } });
    expect((await t.get()).latest.errorMessage).toContain("Deployment Status");

    const other = request.agent(t.app);
    await registerAndLogin(other, "other");
    expect((await other.get(t.url("/deployment"))).status).toBeGreaterThanOrEqual(403);

    await ProjectTechnicalDesign.updateOne({ _id: t.design._id }, { status: "draft" });
    expect((await t.start("validate")).status).toBe(400);
  });
});
