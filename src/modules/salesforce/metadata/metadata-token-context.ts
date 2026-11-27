import { AppError } from "../../../middleware/error-handler.js";
import type { createSalesforceService } from "../salesforce.service.js";
import { MetadataExtractionJob } from "./models/metadata-extraction-job.model.js";

export async function withSalesforceJobToken<T>(
  salesforceService: ReturnType<typeof createSalesforceService>,
  jobId: string,
  action: (connection: { accessToken: string; instanceUrl: string }) => Promise<T>,
): Promise<T> {
  const job = await MetadataExtractionJob.findById(jobId);
  if (!job) {
    throw new AppError("Metadata extraction job not found", 404);
  }

  const connection = await salesforceService.ensureConnectionAccessToken(
    job.workspaceId.toString(),
    job.createdBy.toString(),
    job.salesforceConnectionId.toString(),
  );

  try {
    return await action(connection);
  } catch (error) {
    if (!(error instanceof AppError) || error.statusCode !== 401) {
      throw error;
    }

    await salesforceService.refreshConnectionInternal(
      job.workspaceId.toString(),
      job.salesforceConnectionId.toString(),
    );

    const refreshed = await salesforceService.ensureConnectionAccessToken(
      job.workspaceId.toString(),
      job.createdBy.toString(),
      job.salesforceConnectionId.toString(),
    );
    return action(refreshed);
  }
}