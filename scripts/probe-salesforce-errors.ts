import dotenv from "dotenv";
import { parseEnv } from "../src/config/env.js";
import { connectDatabase, disconnectDatabase } from "../src/database/mongoose.js";
import { createLogger } from "../src/utils/logger.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { createSalesforceOAuthClient } from "../src/modules/salesforce/salesforce-oauth.client.js";
import { createSalesforceService } from "../src/modules/salesforce/salesforce.service.js";
import { TOOLING_SYSTEM_PERMISSION_FIELDS } from "../src/modules/salesforce/metadata/security-metadata-parser.js";

dotenv.config();

async function probe(label: string, url: string, accessToken: string) {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
  });
  const body = await res.text();
  console.log(`--- ${label} [${res.status}]`);
  console.log(body.slice(0, 800));
}

async function main() {
  const env = parseEnv();
  const logger = createLogger("silent");
  await connectDatabase(env.MONGODB_URI, logger, env);
  const conn = await SalesforceConnection.findOne({ connectionStatus: "active" });
  if (!conn) {
    throw new Error("no_connection");
  }
  const sf = createSalesforceService({
    env,
    oauthClient: createSalesforceOAuthClient(env),
    logger,
  });
  const access = await sf.ensureConnectionAccessToken(
    conn.workspaceId.toString(),
    conn.connectedBy.toString(),
    conn._id.toString(),
  );
  const base = `${access.instanceUrl.replace(/\/$/, "")}/services/data/v${env.SALESFORCE_API_VERSION}`;

  await probe(
    "permissionSet minimal",
    `${base}/query?q=${encodeURIComponent("SELECT Id,Name,Label,IsOwnedByProfile FROM PermissionSet LIMIT 5")}`,
    access.accessToken,
  );

  const withLicense =
    "SELECT Id,Name,Label,LicenseId,License.Name,IsOwnedByProfile FROM PermissionSet LIMIT 5";
  await probe(
    "permissionSet with license",
    `${base}/query?q=${encodeURIComponent(withLicense)}`,
    access.accessToken,
  );

  const withPerms = `SELECT Id,Name,${TOOLING_SYSTEM_PERMISSION_FIELDS.slice(0, 3).join(",")} FROM PermissionSet LIMIT 2`;
  await probe(
    "permissionSet with permission fields",
    `${base}/query?q=${encodeURIComponent(withPerms)}`,
    access.accessToken,
  );

  await probe(
    "flowDefinition REST",
    `${base}/query?q=${encodeURIComponent("SELECT DurableId,ApiName,Label,IsActive FROM FlowDefinitionView LIMIT 5")}`,
    access.accessToken,
  );

  await probe(
    "flow tooling no metadata",
    `${base}/tooling/query?q=${encodeURIComponent("SELECT Id,DefinitionId,VersionNumber,Status,ProcessType FROM Flow LIMIT 5")}`,
    access.accessToken,
  );

  const flowDefFull =
    "SELECT DurableId,ApiName,Label,Description,ProcessType,TriggerType,TriggerObjectOrEventLabel,NamespacePrefix,ActiveVersionId,LatestVersionId,IsActive,LastModifiedDate,LastModifiedById FROM FlowDefinitionView LIMIT 5";
  await probe(
    "flowDefinition full SOQL",
    `${base}/query?q=${encodeURIComponent(flowDefFull)}`,
    access.accessToken,
  );

  const flowVersionFull =
    "SELECT Id,DefinitionId,MasterLabel,VersionNumber,Status,Description,ProcessType,Metadata,RunInMode,TriggerObjectOrEventId,TriggerType,CreatedDate,LastModifiedDate,LastModifiedById FROM Flow LIMIT 2";
  await probe(
    "flow version with metadata",
    `${base}/tooling/query?q=${encodeURIComponent(flowVersionFull)}`,
    access.accessToken,
  );

  const permFull = `SELECT Id,Name,Label,Description,NamespacePrefix,IsOwnedByProfile,ProfileId,Type,LicenseId,License.Name,${TOOLING_SYSTEM_PERMISSION_FIELDS.join(",")} FROM PermissionSet LIMIT 2`;
  const permNoBad = `SELECT Id,Name,Label,Description,NamespacePrefix,IsOwnedByProfile,ProfileId,Type,LicenseId,License.Name,PermissionsApiEnabled,PermissionsModifyAllData,PermissionsViewAllData,PermissionsAuthorApex,PermissionsCustomizeApplication,PermissionsManageUsers,PermissionsViewSetup,PermissionsManagePublicListViews FROM PermissionSet LIMIT 2`;
  await probe(
    "permissionSet without ManageProfilesAndPermissionSets",
    `${base}/query?q=${encodeURIComponent(permNoBad)}`,
    access.accessToken,
  );

  const flowDefFixed =
    "SELECT DurableId,ApiName,Label,Description,ProcessType,TriggerType,TriggerObjectOrEventLabel,NamespacePrefix,ActiveVersionId,LatestVersionId,IsActive,LastModifiedDate FROM FlowDefinitionView LIMIT 5";
  await probe(
    "flowDefinition without LastModifiedById",
    `${base}/query?q=${encodeURIComponent(flowDefFixed)}`,
    access.accessToken,
  );

  const flowVersionFixed =
    "SELECT Id,DefinitionId,MasterLabel,VersionNumber,Status,Description,ProcessType,Metadata,RunInMode,TriggerType,CreatedDate,LastModifiedDate,LastModifiedById FROM Flow LIMIT 2";
  await probe(
    "flow version fixed fields",
    `${base}/tooling/query?q=${encodeURIComponent(flowVersionFixed)}`,
    access.accessToken,
  );

  await probe(
    "permission set group minimal",
    `${base}/query?q=${encodeURIComponent("SELECT Id,DeveloperName,MasterLabel,Status FROM PermissionSetGroup LIMIT 5")}`,
    access.accessToken,
  );

  const defs = await fetch(
    `${base}/query?q=${encodeURIComponent("SELECT DurableId,ApiName,ActiveVersionId FROM FlowDefinitionView LIMIT 3")}`,
    { headers: { Authorization: `Bearer ${access.accessToken}`, Accept: "application/json" } },
  );
  const defJson = (await defs.json()) as { records?: Array<Record<string, string>> };
  const apiName = defJson.records?.[0]?.ApiName;
  const activeVersionId = defJson.records?.[0]?.ActiveVersionId;
  await probe(
    "flowDefinition tooling",
    `${base}/tooling/query?q=${encodeURIComponent("SELECT Id,DeveloperName,NamespacePrefix,ActiveVersionId FROM FlowDefinition LIMIT 5")}`,
    access.accessToken,
  );
  if (activeVersionId) {
    await probe(
      "flow by active version id",
      `${base}/tooling/query?q=${encodeURIComponent(`SELECT Id,DefinitionId,VersionNumber,Status FROM Flow WHERE Id='${activeVersionId}'`)}`,
      access.accessToken,
    );
  }
  if (apiName) {
    await probe(
      "flow versions by definition developer name",
      `${base}/tooling/query?q=${encodeURIComponent(`SELECT Id,DefinitionId,VersionNumber FROM Flow WHERE Definition.DeveloperName='${apiName}' LIMIT 5`)}`,
      access.accessToken,
    );
  }

  await disconnectDatabase(logger);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});