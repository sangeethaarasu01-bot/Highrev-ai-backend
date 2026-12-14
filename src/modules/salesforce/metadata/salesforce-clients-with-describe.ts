import {
  buildFlowDefinitionViewSelectFields,
  buildFlowVersionSelectFields,
  buildPermissionSetGroupSelectFields,
  buildPermissionSetSelectFields,
  fetchObjectFieldNames,
} from "./salesforce-describe-fields.js";
import {
  createSalesforceSecurityClient,
  type SalesforceSecurityClient,
} from "./salesforce-security.client.js";
import {
  createSalesforceToolingClient,
  type SalesforceToolingClient,
} from "./salesforce-tooling.client.js";

const FALLBACK_FLOW_DEFINITION_SOQL =
  "SELECT DurableId,ApiName,Label,Description,ProcessType,TriggerType,TriggerObjectOrEventLabel,NamespacePrefix,ActiveVersionId,LatestVersionId,IsActive,LastModifiedDate FROM FlowDefinitionView";

const FALLBACK_FLOW_VERSION_SOQL =
  "SELECT Id,DefinitionId,MasterLabel,VersionNumber,Status,Description,ProcessType,Metadata,RunInMode,CreatedDate,LastModifiedDate,LastModifiedById FROM Flow";

export async function createToolingClientWithFieldDiscovery(input: {
  instanceUrl: string;
  accessToken: string;
  apiVersion: string;
  maxAttempts?: number;
}): Promise<SalesforceToolingClient> {
  let flowDefinitionSoql = FALLBACK_FLOW_DEFINITION_SOQL;
  let flowVersionSoql = FALLBACK_FLOW_VERSION_SOQL;
  try {
    const viewFields = await fetchObjectFieldNames(
      input.instanceUrl,
      input.accessToken,
      input.apiVersion,
      "FlowDefinitionView",
      { api: "rest" },
    );
    const selected = buildFlowDefinitionViewSelectFields(viewFields);
    if (selected.length > 0) {
      flowDefinitionSoql = `SELECT ${selected} FROM FlowDefinitionView`;
    }
  } catch {
    // FlowDefinitionView describe is unavailable in some contexts; keep fallback SOQL.
  }
  try {
    const flowFields = await fetchObjectFieldNames(
      input.instanceUrl,
      input.accessToken,
      input.apiVersion,
      "Flow",
      { api: "tooling" },
    );
    const selected = buildFlowVersionSelectFields(flowFields);
    if (selected.length > 0) {
      flowVersionSoql = `SELECT ${selected} FROM Flow`;
    }
  } catch {
    // Keep fallback tooling Flow SOQL.
  }
  return createSalesforceToolingClient({
    ...input,
    flowDefinitionSoql,
    flowVersionSoql,
  });
}

export async function createSecurityClientWithFieldDiscovery(input: {
  instanceUrl: string;
  accessToken: string;
  apiVersion: string;
  maxAttempts?: number;
}): Promise<SalesforceSecurityClient> {
  let permissionSetSoql: string | undefined;
  let permissionSetGroupSoql: string | undefined;
  try {
    const permissionSetFields = await fetchObjectFieldNames(
      input.instanceUrl,
      input.accessToken,
      input.apiVersion,
      "PermissionSet",
      { api: "rest" },
    );
    const select = buildPermissionSetSelectFields(permissionSetFields);
    permissionSetSoql = `SELECT ${select} FROM PermissionSet`;
  } catch {
    // Keep client defaults.
  }
  try {
    const groupFields = await fetchObjectFieldNames(
      input.instanceUrl,
      input.accessToken,
      input.apiVersion,
      "PermissionSetGroup",
      { api: "rest" },
    );
    const selected = buildPermissionSetGroupSelectFields(groupFields);
    if (selected.length > 0) {
      permissionSetGroupSoql = `SELECT ${selected} FROM PermissionSetGroup`;
    }
  } catch {
    // Keep client defaults.
  }
  return createSalesforceSecurityClient({
    ...input,
    permissionSetSoql,
    permissionSetGroupSoql,
  });
}