import dotenv from "dotenv";
import { parseEnv } from "../src/config/env.js";
import { connectDatabase, disconnectDatabase } from "../src/database/mongoose.js";
import { createLogger } from "../src/utils/logger.js";
import { MetadataExtractionJob } from "../src/modules/salesforce/metadata/models/metadata-extraction-job.model.js";
import { SalesforceMetadataSnapshot } from "../src/modules/salesforce/metadata/models/salesforce-metadata-snapshot.model.js";

dotenv.config();

async function main() {
  const env = parseEnv();
  const logger = createLogger("silent");
  await connectDatabase(env.MONGODB_URI, logger, env);
  const jobs = await MetadataExtractionJob.find({
    jobType: { $in: ["security_metadata", "flow_metadata"] },
  })
    .sort({ createdAt: -1 })
    .limit(4)
    .lean();
  const snapshots = await SalesforceMetadataSnapshot.find({
    snapshotKind: { $in: ["security_metadata", "flow_metadata"] },
  })
    .sort({ version: -1 })
    .limit(4)
    .lean();
  console.log(JSON.stringify({ jobs, snapshots }, null, 2));
  await disconnectDatabase(logger);
}

main();