export function objectApiNameFromMetadataFullName(
  metadataType: "ValidationRule" | "RecordType" | "Layout",
  fullName: string,
): string {
  if (metadataType === "Layout") {
    const dash = fullName.indexOf("-");
    return dash > 0 ? fullName.slice(0, dash) : fullName;
  }
  const dot = fullName.indexOf(".");
  return dot > 0 ? fullName.slice(0, dot) : fullName;
}

export function componentApiNameFromMetadataFullName(
  metadataType: "ValidationRule" | "RecordType" | "Layout",
  fullName: string,
): string {
  if (metadataType === "Layout") {
    const dash = fullName.indexOf("-");
    return dash > 0 ? fullName.slice(dash + 1) : fullName;
  }
  const dot = fullName.indexOf(".");
  return dot > 0 ? fullName.slice(dot + 1) : fullName;
}

export function parseValidationRuleXml(xml: string, fullName: string) {
  const activeMatch = xml.match(/<active>([^<]*)<\/active>/i);
  const descriptionMatch = xml.match(/<description>([^<]*)<\/description>/i);
  const errorMessageMatch = xml.match(/<errorMessage>([^<]*)<\/errorMessage>/i);
  const errorDisplayFieldMatch = xml.match(/<errorDisplayField>([^<]*)<\/errorDisplayField>/i);
  return {
    objectApiName: objectApiNameFromMetadataFullName("ValidationRule", fullName),
    apiName: componentApiNameFromMetadataFullName("ValidationRule", fullName),
    fullName,
    active: activeMatch?.[1]?.toLowerCase() === "true",
    description: descriptionMatch?.[1]?.trim() || undefined,
    errorMessage: errorMessageMatch?.[1]?.trim() || undefined,
    errorDisplayField: errorDisplayFieldMatch?.[1]?.trim() || undefined,
  };
}

export function parseRecordTypeXml(xml: string, fullName: string) {
  const labelMatch = xml.match(/<label>([^<]*)<\/label>/i);
  const activeMatch = xml.match(/<active>([^<]*)<\/active>/i);
  const descriptionMatch = xml.match(/<description>([^<]*)<\/description>/i);
  return {
    objectApiName: objectApiNameFromMetadataFullName("RecordType", fullName),
    apiName: componentApiNameFromMetadataFullName("RecordType", fullName),
    fullName,
    label: labelMatch?.[1]?.trim() || fullName,
    active: activeMatch?.[1]?.toLowerCase() !== "false",
    description: descriptionMatch?.[1]?.trim() || undefined,
  };
}

export function parseLayoutXml(xml: string, fullName: string) {
  return {
    objectApiName: objectApiNameFromMetadataFullName("Layout", fullName),
    apiName: componentApiNameFromMetadataFullName("Layout", fullName),
    fullName,
    layoutType: xml.match(/<layoutType>([^<]*)<\/layoutType>/i)?.[1]?.trim(),
  };
}