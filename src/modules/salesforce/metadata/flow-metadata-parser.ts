/**
 * Parses Salesforce Flow metadata documents (Tooling API JSON or Metadata API XML serialized as JSON).
 */

export type ParsedFlowMetadata = {
  fullName?: string;
  apiVersion?: number;
  processType?: string;
  description?: string;
  runInMode?: string;
  triggerObject?: string;
  triggerType?: string;
  triggerEvents: string[];
  entryCondition?: string;
  executionOrder?: number;
  scheduledPaths: string[];
  elements: ParsedFlowElement[];
  connections: ParsedFlowConnection[];
  variables: string[];
  constants: string[];
  formulas: string[];
  referencedObjects: string[];
  referencedFields: string[];
  invokedApexClasses: string[];
  subflowReferences: string[];
  rawFormat: "json" | "xml";
};

export type ParsedFlowElement = {
  developerName: string;
  label?: string;
  elementType: string;
  attributes?: Record<string, unknown>;
};

export type ParsedFlowConnection = {
  sourceDeveloperName: string;
  targetDeveloperName: string;
  connectorType: string;
  outcomeName?: string;
  isDefaultPath?: boolean;
};

const FLOW_ELEMENT_COLLECTIONS: Array<{ key: string; type: string }> = [
  { key: "start", type: "start" },
  { key: "decisions", type: "decision" },
  { key: "assignments", type: "assignment" },
  { key: "recordLookups", type: "get_records" },
  { key: "recordCreates", type: "create_records" },
  { key: "recordUpdates", type: "update_records" },
  { key: "recordDeletes", type: "delete_records" },
  { key: "loops", type: "loop" },
  { key: "collectionProcessors", type: "collection_processor" },
  { key: "actionCalls", type: "action_call" },
  { key: "subflows", type: "subflow" },
  { key: "screens", type: "screen" },
  { key: "waits", type: "wait" },
  { key: "transforms", type: "transform" },
];

function asObject(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function readConnectorTarget(connector: unknown): {
  target?: string;
  label?: string;
  isDefault?: boolean;
} {
  const object = asObject(connector);
  if (!object) {
    return {};
  }
  const targetReference = object.targetReference;
  return {
    target: typeof targetReference === "string" ? targetReference : undefined,
    label: typeof object.label === "string" ? object.label : undefined,
  };
}

function addConnection(
  connections: ParsedFlowConnection[],
  input: Omit<ParsedFlowConnection, "targetDeveloperName"> & {
    targetDeveloperName?: string;
  },
) {
  if (!input.targetDeveloperName) {
    return;
  }
  connections.push({
    sourceDeveloperName: input.sourceDeveloperName,
    targetDeveloperName: input.targetDeveloperName,
    connectorType: input.connectorType,
    outcomeName: input.outcomeName,
    isDefaultPath: input.isDefaultPath,
  });
}

function extractElementConnectors(
  sourceName: string,
  element: Record<string, unknown>,
  connections: ParsedFlowConnection[],
) {
  const connector = readConnectorTarget(element.connector);
  addConnection(connections, {
    sourceDeveloperName: sourceName,
    targetDeveloperName: connector.target,
    connectorType: "connector",
    outcomeName: connector.label,
  });

  const fault = readConnectorTarget(element.faultConnector);
  addConnection(connections, {
    sourceDeveloperName: sourceName,
    targetDeveloperName: fault.target,
    connectorType: "fault",
    outcomeName: fault.label,
  });

  const defaultConnector = readConnectorTarget(element.defaultConnector);
  addConnection(connections, {
    sourceDeveloperName: sourceName,
    targetDeveloperName: defaultConnector.target,
    connectorType: "default",
    outcomeName:
      typeof element.defaultConnectorLabel === "string"
        ? element.defaultConnectorLabel
        : defaultConnector.label,
    isDefaultPath: true,
  });

  const rules = element.rules;
  if (Array.isArray(rules)) {
    for (const rule of rules) {
      const ruleObject = asObject(rule);
      if (!ruleObject) {
        continue;
      }
      const ruleConnector = readConnectorTarget(ruleObject.connector);
      addConnection(connections, {
        sourceDeveloperName: sourceName,
        targetDeveloperName: ruleConnector.target,
        connectorType: "outcome",
        outcomeName:
          typeof ruleObject.name === "string"
            ? ruleObject.name
            : ruleConnector.label,
      });
    }
  }

  const scheduledPaths = element.scheduledPaths;
  if (Array.isArray(scheduledPaths)) {
    for (const path of scheduledPaths) {
      const pathObject = asObject(path);
      if (!pathObject) {
        continue;
      }
      const pathConnector = readConnectorTarget(pathObject.connector);
      addConnection(connections, {
        sourceDeveloperName: sourceName,
        targetDeveloperName: pathConnector.target,
        connectorType: "scheduled_path",
        outcomeName:
          typeof pathObject.name === "string" ? pathObject.name : undefined,
      });
    }
  }
}

export function parseFlowMetadataContent(
  content: string,
  formatHint?: "json" | "xml",
): ParsedFlowMetadata {
  const trimmed = content.trim();
  const format: "json" | "xml" =
    formatHint ??
    (trimmed.startsWith("<") || trimmed.startsWith("<?xml") ? "xml" : "json");

  if (format === "xml") {
    return parseFlowXmlLite(trimmed);
  }

  const metadata = JSON.parse(trimmed) as Record<string, unknown>;
  return parseFlowMetadataObject(metadata, "json");
}

export function parseFlowMetadataObject(
  metadata: Record<string, unknown>,
  rawFormat: "json" | "xml",
): ParsedFlowMetadata {
  const elements: ParsedFlowElement[] = [];
  const connections: ParsedFlowConnection[] = [];

  const referencedObjects = new Set<string>();
  const referencedFields = new Set<string>();
  const invokedApexClasses = new Set<string>();
  const subflowReferences = new Set<string>();
  const variables: string[] = [];
  const constants: string[] = [];
  const formulas: string[] = [];
  const scheduledPaths: string[] = [];
  const triggerEvents: string[] = [];

  for (const { key, type } of FLOW_ELEMENT_COLLECTIONS) {
    const value = metadata[key];
    if (key === "start") {
      const start = asObject(value);
      if (start) {
        const startName =
          typeof start.name === "string" ? start.name : "Start";
        elements.push({
          developerName: startName,
          label: typeof start.label === "string" ? start.label : undefined,
          elementType: type,
          attributes: {
            object: start.object,
            triggerType: start.triggerType,
            recordTriggerType: start.recordTriggerType,
          },
        });
        extractElementConnectors(startName, start, connections);

        if (typeof start.object === "string") {
          referencedObjects.add(start.object);
        }
        if (typeof start.triggerType === "string") {
          triggerEvents.push(start.triggerType);
        }
        if (typeof start.recordTriggerType === "string") {
          triggerEvents.push(start.recordTriggerType);
        }
        const paths = start.scheduledPaths;
        if (Array.isArray(paths)) {
          for (const path of paths) {
            const pathObject = asObject(path);
            if (pathObject && typeof pathObject.name === "string") {
              scheduledPaths.push(pathObject.name);
            }
          }
        }
      }
      continue;
    }

    if (!Array.isArray(value)) {
      continue;
    }

    for (const item of value) {
      const element = asObject(item);
      if (!element || typeof element.name !== "string") {
        continue;
      }
      elements.push({
        developerName: element.name,
        label: typeof element.label === "string" ? element.label : undefined,
        elementType: type,
        attributes: summarizeElementAttributes(element, type),
      });
      extractElementConnectors(element.name, element, connections);

      if (typeof element.object === "string") {
        referencedObjects.add(element.object);
      }
      if (type === "action_call") {
        if (
          element.actionType === "apex" &&
          typeof element.actionName === "string"
        ) {
          invokedApexClasses.add(element.actionName);
        }
      }
      if (type === "subflow" && typeof element.flowName === "string") {
        subflowReferences.add(element.flowName);
      }
      collectFieldReferences(element, referencedFields);
    }
  }

  const formulasValue = metadata.formulas;
  if (Array.isArray(formulasValue)) {
    for (const formula of formulasValue) {
      const formulaObject = asObject(formula);
      if (formulaObject && typeof formulaObject.name === "string") {
        formulas.push(formulaObject.name);
      }
    }
  }

  const variablesValue = metadata.variables;
  if (Array.isArray(variablesValue)) {
    for (const variable of variablesValue) {
      const variableObject = asObject(variable);
      if (variableObject && typeof variableObject.name === "string") {
        variables.push(variableObject.name);
      }
    }
  }

  const constantsValue = metadata.constants;
  if (Array.isArray(constantsValue)) {
    for (const constant of constantsValue) {
      const constantObject = asObject(constant);
      if (constantObject && typeof constantObject.name === "string") {
        constants.push(constantObject.name);
      }
    }
  }

  const start = asObject(metadata.start);
  const entryCondition =
    typeof start?.filterLogic === "string"
      ? start.filterLogic
      : typeof start?.conditionLogic === "string"
        ? start.conditionLogic
        : undefined;

  return {
    fullName:
      typeof metadata.fullName === "string" ? metadata.fullName : undefined,
    apiVersion:
      typeof metadata.apiVersion === "number" ? metadata.apiVersion : undefined,
    processType:
      typeof metadata.processType === "string"
        ? metadata.processType
        : undefined,
    description:
      typeof metadata.description === "string"
        ? metadata.description
        : undefined,
    runInMode:
      typeof metadata.runInMode === "string" ? metadata.runInMode : undefined,
    triggerObject:
      typeof start?.object === "string" ? start.object : undefined,
    triggerType:
      typeof start?.triggerType === "string" ? start.triggerType : undefined,
    triggerEvents,
    entryCondition,
    executionOrder:
      typeof metadata.executionOrder === "number"
        ? metadata.executionOrder
        : undefined,
    scheduledPaths,
    elements,
    connections,
    variables,
    constants,
    formulas,
    referencedObjects: [...referencedObjects],
    referencedFields: [...referencedFields],
    invokedApexClasses: [...invokedApexClasses],
    subflowReferences: [...subflowReferences],
    rawFormat,
  };
}

function summarizeElementAttributes(
  element: Record<string, unknown>,
  type: string,
): Record<string, unknown> | undefined {
  const attributes: Record<string, unknown> = {};
  if (typeof element.object === "string") {
    attributes.object = element.object;
  }
  if (typeof element.actionType === "string") {
    attributes.actionType = element.actionType;
  }
  if (typeof element.actionName === "string") {
    attributes.actionName = element.actionName;
  }
  if (typeof element.flowName === "string") {
    attributes.flowName = element.flowName;
  }
  if (type === "collection_processor" && typeof element.elementSubtype === "string") {
    attributes.elementSubtype = element.elementSubtype;
  }
  return Object.keys(attributes).length > 0 ? attributes : undefined;
}

function collectFieldReferences(
  element: Record<string, unknown>,
  referencedFields: Set<string>,
) {
  const filters = element.filters;
  if (!Array.isArray(filters)) {
    return;
  }
  for (const filter of filters) {
    const filterObject = asObject(filter);
    if (filterObject && typeof filterObject.field === "string") {
      referencedFields.add(filterObject.field);
    }
  }
}

function parseFlowXmlLite(xml: string): ParsedFlowMetadata {
  const processTypeMatch = xml.match(/<processType>([^<]+)<\/processType>/i);
  const apiVersionMatch = xml.match(/<apiVersion>([^<]+)<\/apiVersion>/i);
  const fullNameMatch = xml.match(/<fullName>([^<]+)<\/fullName>/i);
  const labelMatch = xml.match(/<label>([^<]+)<\/label>/i);
  const descriptionMatch = xml.match(/<description>([^<]+)<\/description>/i);

  const elements: ParsedFlowElement[] = [];
  const nameMatches = xml.matchAll(/<name>([^<]+)<\/name>/gi);
  for (const match of nameMatches) {
    elements.push({
      developerName: match[1] ?? "unknown",
      elementType: "unknown",
    });
  }

  const startElement: ParsedFlowElement = {
    developerName: "Start",
    label: labelMatch?.[1],
    elementType: "start",
  };
  if (!elements.some((item) => item.developerName === "Start")) {
    elements.unshift(startElement);
  }

  return {
    fullName: fullNameMatch?.[1],
    apiVersion: apiVersionMatch ? Number(apiVersionMatch[1]) : undefined,
    processType: processTypeMatch?.[1],
    description: descriptionMatch?.[1],
    triggerEvents: [],
    scheduledPaths: [],
    elements,
    connections: [],
    variables: [],
    constants: [],
    formulas: [],
    referencedObjects: [],
    referencedFields: [],
    invokedApexClasses: [],
    subflowReferences: [],
    rawFormat: "xml",
  };
}