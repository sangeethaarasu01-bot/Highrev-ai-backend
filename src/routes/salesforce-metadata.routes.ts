import { Router } from "express";
import type { Env } from "../config/env.js";
import type { Logger } from "pino";
import {
  createRequireAuth,
  createRequireWorkspaceRole,
} from "../middleware/auth.js";
import { createRequireWorkspaceQueryMembership } from "../middleware/salesforce-auth.js";
import { createSalesforceMetadataExtractRateLimit } from "../middleware/rate-limit.js";
import { createSalesforceOAuthClient } from "../modules/salesforce/salesforce-oauth.client.js";
import { createSalesforceService } from "../modules/salesforce/salesforce.service.js";
import { createMetadataExtractionProcessor } from "../modules/salesforce/metadata/metadata-extraction.processor.js";
import { createApexExtractionProcessor } from "../modules/salesforce/metadata/apex-extraction.processor.js";
import { createFlowExtractionProcessor } from "../modules/salesforce/metadata/flow-extraction.processor.js";
import { createInProcessMetadataQueue } from "../modules/salesforce/metadata/metadata-queue.js";
import { createMetadataJobRouter } from "../modules/salesforce/metadata/metadata-job-router.js";
import { createMongoSourceCodeStorage } from "../modules/salesforce/metadata/storage/source-code-storage.js";
import { createApexExtractionService } from "../modules/salesforce/metadata/apex-extraction.service.js";
import { createApexController } from "../modules/salesforce/metadata/apex.controller.js";
import { createFlowExtractionService } from "../modules/salesforce/metadata/flow-extraction.service.js";
import { createFlowController } from "../modules/salesforce/metadata/flow.controller.js";
import { createSecurityExtractionProcessor } from "../modules/salesforce/metadata/security-extraction.processor.js";
import { createSecurityExtractionService } from "../modules/salesforce/metadata/security-extraction.service.js";
import { createSecurityController } from "../modules/salesforce/metadata/security.controller.js";
import { createLwcExtractionProcessor } from "../modules/salesforce/metadata/lwc-extraction.processor.js";
import { createLwcExtractionService } from "../modules/salesforce/metadata/lwc-extraction.service.js";
import { createLwcController } from "../modules/salesforce/metadata/lwc.controller.js";
import { createMetadataExtractionService } from "../modules/salesforce/metadata/metadata-extraction.service.js";
import { createMetadataController } from "../modules/salesforce/metadata/metadata.controller.js";
import type { SalesforceRestClient } from "../modules/salesforce/metadata/salesforce-rest.client.js";
import type { SalesforceToolingClient } from "../modules/salesforce/metadata/salesforce-tooling.client.js";
import type { SalesforceMetadataApiClient } from "../modules/salesforce/metadata/salesforce-metadata-api.client.js";
import type { SalesforceSecurityClient } from "../modules/salesforce/metadata/salesforce-security.client.js";
import type { SalesforceOAuthClient } from "../modules/salesforce/salesforce-oauth.client.js";
import type { SourceCodeStorage } from "../modules/salesforce/metadata/storage/source-code-storage.js";

export type SalesforceMetadataRouterDeps = {
  env: Env;
  logger: Logger;
  oauthClient?: SalesforceOAuthClient;
  restClientFactory?: (input: {
    instanceUrl: string;
    accessToken: string;
  }) => SalesforceRestClient;
  toolingClientFactory?: (input: {
    instanceUrl: string;
    accessToken: string;
  }) => SalesforceToolingClient;
  metadataApiClientFactory?: (input: {
    instanceUrl: string;
    accessToken: string;
  }) => SalesforceMetadataApiClient;
  securityClientFactory?: (input: {
    instanceUrl: string;
    accessToken: string;
  }) => SalesforceSecurityClient;
  sourceCodeStorage?: SourceCodeStorage;
};

export function createSalesforceMetadataRouter(
  deps: SalesforceMetadataRouterDeps,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(deps.env);
  const requireWorkspaceQuery = createRequireWorkspaceQueryMembership();
  const memberAccess = [
    requireAuth,
    requireWorkspaceQuery,
    createRequireWorkspaceRole("member"),
  ];

  const oauthClient =
    deps.oauthClient ?? createSalesforceOAuthClient(deps.env);
  const salesforceService = createSalesforceService({
    env: deps.env,
    oauthClient,
    logger: deps.logger,
  });

  const sourceCodeStorage =
    deps.sourceCodeStorage ?? createMongoSourceCodeStorage();

  const objectProcessor = createMetadataExtractionProcessor({
    env: deps.env,
    logger: deps.logger,
    salesforceService,
    createRestClient: deps.restClientFactory,
    createMetadataApiClient: deps.metadataApiClientFactory,
  });
  const apexProcessor = createApexExtractionProcessor({
    env: deps.env,
    logger: deps.logger,
    salesforceService,
    sourceCodeStorage,
    createToolingClient: deps.toolingClientFactory,
  });
  const flowProcessor = createFlowExtractionProcessor({
    env: deps.env,
    logger: deps.logger,
    salesforceService,
    sourceCodeStorage,
    createToolingClient: deps.toolingClientFactory,
    createMetadataApiClient: deps.metadataApiClientFactory,
  });
  const securityProcessor = createSecurityExtractionProcessor({
    env: deps.env,
    logger: deps.logger,
    salesforceService,
    createSecurityClient: deps.securityClientFactory,
  });
  const lwcProcessor = createLwcExtractionProcessor({
    env: deps.env,
    logger: deps.logger,
    salesforceService,
    createToolingClient: deps.toolingClientFactory,
  });
  const compositeProcessor = createMetadataJobRouter({
    objectMetadataRunner: objectProcessor,
    apexMetadataRunner: apexProcessor,
    flowMetadataRunner: flowProcessor,
    securityMetadataRunner: securityProcessor,
    lwcMetadataRunner: lwcProcessor,
  });

  const metadataQueue = createInProcessMetadataQueue(compositeProcessor);
  const metadataService = createMetadataExtractionService({ metadataQueue });
  const apexService = createApexExtractionService({
    metadataQueue,
    sourceCodeStorage,
  });
  const controller = createMetadataController(metadataService);
  const apexController = createApexController(apexService);
  const flowService = createFlowExtractionService({
    metadataQueue,
    sourceCodeStorage,
  });
  const flowController = createFlowController(flowService);
  const securityService = createSecurityExtractionService({ metadataQueue });
  const securityController = createSecurityController(securityService);
  const lwcService = createLwcExtractionService({ metadataQueue });
  const lwcController = createLwcController(lwcService);
  const extractRateLimit = createSalesforceMetadataExtractRateLimit(deps.env);

  router.post(
    "/extract",
    requireAuth,
    extractRateLimit,
    requireWorkspaceQuery,
    createRequireWorkspaceRole("member"),
    controller.extract,
  );
  router.get("/jobs", ...memberAccess, controller.listJobs);
  router.get("/jobs/:jobId", ...memberAccess, controller.getJob);
  router.get("/snapshots", ...memberAccess, controller.listSnapshots);
  router.get("/objects", ...memberAccess, controller.listObjects);
  router.get("/objects/:objectId", ...memberAccess, controller.getObject);
  router.get("/objects/:objectId/fields", ...memberAccess, controller.listObjectFields);
  router.get("/relationships", ...memberAccess, controller.listRelationships);
  router.get("/validation-rules", ...memberAccess, controller.listValidationRules);
  router.get("/record-types", ...memberAccess, controller.listRecordTypes);
  router.get("/page-layouts", ...memberAccess, controller.listPageLayouts);

  router.post(
    "/apex/extract",
    requireAuth,
    extractRateLimit,
    requireWorkspaceQuery,
    createRequireWorkspaceRole("member"),
    apexController.extract,
  );
  router.get("/apex/classes", ...memberAccess, apexController.listClasses);
  router.get("/apex/classes/:id", ...memberAccess, apexController.getClass);
  router.get("/apex/classes/:id/source", ...memberAccess, apexController.getClassSource);
  router.get("/apex/triggers", ...memberAccess, apexController.listTriggers);
  router.get("/apex/triggers/:id", ...memberAccess, apexController.getTrigger);
  router.get(
    "/apex/triggers/:id/source",
    ...memberAccess,
    apexController.getTriggerSource,
  );

  router.post(
    "/flows/extract",
    requireAuth,
    extractRateLimit,
    requireWorkspaceQuery,
    createRequireWorkspaceRole("member"),
    flowController.extract,
  );
  router.get("/flows", ...memberAccess, flowController.listFlows);
  router.get("/flows/:id", ...memberAccess, flowController.getFlow);
  router.get("/flows/:id/versions", ...memberAccess, flowController.listVersions);
  router.get("/flows/:id/elements", ...memberAccess, flowController.listElements);
  router.get(
    "/flows/:id/connections",
    ...memberAccess,
    flowController.listConnections,
  );
  router.get("/flows/:id/source", ...memberAccess, flowController.getSource);

  router.post(
    "/security/extract",
    requireAuth,
    extractRateLimit,
    requireWorkspaceQuery,
    createRequireWorkspaceRole("member"),
    securityController.extract,
  );
  router.get(
    "/security/profiles",
    ...memberAccess,
    securityController.listProfiles,
  );
  router.get(
    "/security/permission-sets",
    ...memberAccess,
    securityController.listPermissionSets,
  );
  router.get(
    "/security/permission-set-groups",
    ...memberAccess,
    securityController.listPermissionSetGroups,
  );
  router.get(
    "/security/object-permissions",
    ...memberAccess,
    securityController.listObjectPermissions,
  );
  router.get(
    "/security/field-permissions",
    ...memberAccess,
    securityController.listFieldPermissions,
  );
  router.get(
    "/security/system-permissions",
    ...memberAccess,
    securityController.listSystemPermissions,
  );
  router.get(
    "/security/component-access",
    ...memberAccess,
    securityController.listComponentAccess,
  );

  router.post(
    "/lwc/extract",
    requireAuth,
    extractRateLimit,
    requireWorkspaceQuery,
    createRequireWorkspaceRole("member"),
    lwcController.extract,
  );
  router.get("/lwc/bundles", ...memberAccess, lwcController.listBundles);
  router.get("/lwc/resources", ...memberAccess, lwcController.listResources);

  return router;
}