export type SfFieldDescribe = {
  name: string;
  type: string;
  referenceTo?: string[];
};

export type SfObjectDescribe = {
  fields: SfFieldDescribe[];
};

export async function fetchObjectFieldNames(
  instanceUrl: string,
  accessToken: string,
  apiVersion: string,
  objectApiName: string,
  options?: {
    api?: "rest" | "tooling";
  },
): Promise<Set<string>> {
  const base = `${instanceUrl.replace(/\/$/, "")}/services/data/v${apiVersion}`;
  const segment =
    options?.api === "tooling" ? "tooling/sobjects" : "sobjects";
  const url = `${base}/${segment}/${encodeURIComponent(objectApiName)}/describe`;
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });
  const payload = (await response.json().catch(() => ({}))) as SfObjectDescribe & {
    message?: string;
  };
  if (!response.ok) {
    throw new Error(payload.message ?? `Describe failed for ${objectApiName} (${response.status})`);
  }
  return new Set((payload.fields ?? []).map((field) => field.name));
}

export function filterExistingFields(
  available: Set<string>,
  candidates: string[],
): string[] {
  return candidates.filter((name) => available.has(name));
}

export function buildPermissionSetSelectFields(available: Set<string>): string {
  const base = filterExistingFields(available, [
    "Id",
    "Name",
    "Label",
    "Description",
    "NamespacePrefix",
    "IsOwnedByProfile",
    "ProfileId",
    "Type",
    "LicenseId",
  ]);
  const permissionFlags = [...available].filter((name) => name.startsWith("Permissions"));
  const withRelationship = available.has("LicenseId") ? [...base, "License.Name"] : base;
  return [...new Set([...withRelationship, ...permissionFlags.sort()])].join(",");
}

export function buildPermissionSetGroupSelectFields(available: Set<string>): string {
  const candidates = [
    "Id",
    "DeveloperName",
    "MasterLabel",
    "Description",
    "NamespacePrefix",
    "Status",
    "MutingPermissionSetId",
    "MutingPermissionSet.DeveloperName",
  ];
  return filterExistingFields(available, candidates).join(",");
}

export function buildFlowDefinitionViewSelectFields(available: Set<string>): string {
  const candidates = [
    "DurableId",
    "ApiName",
    "Label",
    "Description",
    "ProcessType",
    "TriggerType",
    "TriggerObjectOrEventLabel",
    "NamespacePrefix",
    "ActiveVersionId",
    "LatestVersionId",
    "IsActive",
    "LastModifiedDate",
  ];
  return filterExistingFields(available, candidates).join(",");
}

export function buildFlowVersionSelectFields(available: Set<string>): string {
  const candidates = [
    "Id",
    "DefinitionId",
    "MasterLabel",
    "VersionNumber",
    "Status",
    "Description",
    "ProcessType",
    "Metadata",
    "RunInMode",
    "CreatedDate",
    "LastModifiedDate",
    "LastModifiedById",
  ];
  return filterExistingFields(available, candidates).join(",");
}