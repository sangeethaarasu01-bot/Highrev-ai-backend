import { MetadataExtractionJob } from "./models/metadata-extraction-job.model.js";
import type { MetadataExtractionJobRunner } from "./metadata-queue.js";

export function createMetadataJobRouter(input: {
  objectMetadataRunner: MetadataExtractionJobRunner;
  apexMetadataRunner: MetadataExtractionJobRunner;
  flowMetadataRunner: MetadataExtractionJobRunner;
  securityMetadataRunner: MetadataExtractionJobRunner;
  lwcMetadataRunner: MetadataExtractionJobRunner;
}): MetadataExtractionJobRunner {
  return {
    async run(jobId: string) {
      const job = await MetadataExtractionJob.findById(jobId).select("jobType");
      if (!job) {
        return;
      }

      if (job.jobType === "apex_metadata") {
        await input.apexMetadataRunner.run(jobId);
        return;
      }

      if (job.jobType === "flow_metadata") {
        await input.flowMetadataRunner.run(jobId);
        return;
      }

      if (job.jobType === "security_metadata") {
        await input.securityMetadataRunner.run(jobId);
        return;
      }

      if (job.jobType === "lwc_metadata") {
        await input.lwcMetadataRunner.run(jobId);
        return;
      }

      await input.objectMetadataRunner.run(jobId);
    },
  };
}