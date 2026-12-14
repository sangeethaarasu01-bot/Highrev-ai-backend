import dotenv from "dotenv";
import { parseEnv } from "../src/config/env.js";
import { connectDatabase, disconnectDatabase } from "../src/database/mongoose.js";
import { createLogger } from "../src/utils/logger.js";
import { SalesforceConnection } from "../src/modules/salesforce/salesforce-connection.model.js";
import { createSalesforceOAuthClient } from "../src/modules/salesforce/salesforce-oauth.client.js";
import { createSalesforceService } from "../src/modules/salesforce/salesforce.service.js";
import { createToolingClientWithFieldDiscovery } from "../src/modules/salesforce/metadata/salesforce-clients-with-describe.js";
import { flowDefinitionStorageKey } from "../src/modules/salesforce/metadata/flow-extraction.logic.js";

dotenv.config();

async function main() {
  const env = parseEnv();
  const logger = createLogger("silent");
  await connectDatabase(env.MONGODB_URI, logger, env);
  const conn = await SalesforceConnection.findOne({ connectionStatus: "active" });
  if (!conn) throw new Error("no_connection");
  const sf = createSalesforceService({
    env,
    oauthClient: createSalesforceOAuthClient(env),
    logger,
  });
  const { accessToken, instanceUrl } = await sf.ensureConnectionAccessToken(
    conn.workspaceId.toString(),
    conn.connectedBy.toString(),
    conn._id.toString(),
  );
  const tooling = await createToolingClientWithFieldDiscovery({
    instanceUrl,
    accessToken,
    apiVersion: env.SALESFORCE_API_VERSION,
  });
  const definitions = await tooling.queryAllFlowDefinitions();
  const keys = new Map<string, number>();
  for (const definition of definitions) {
    const key = flowDefinitionStorageKey(definition);
    keys.set(key, (keys.get(key) ?? 0) + 1);
  }
  const duplicates = [...keys.entries()].filter(([, count]) => count > 1);
  const missingDurable = definitions.filter((d) => !d.DurableId?.trim()).length;
  console.log(
    JSON.stringify(
      {
        total: definitions.length,
        uniqueKeys: keys.size,
        duplicateKeyGroups: duplicates.length,
        topDuplicates: duplicates
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([key, count]) => ({ key, count })),
        missingDurableId: missingDurable,
        sample: definitions.slice(0, 3).map((d) => ({
          DurableId: d.DurableId,
          ApiName: d.ApiName,
          NamespacePrefix: d.NamespacePrefix,
          storageKey: flowDefinitionStorageKey(d),
        })),
      },
      null,
      2,
    ),
  );
  await disconnectDatabase(logger);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});