import { ProjectCodeGenerationJob } from "./models/project-code-generation-job.model.js";

export const HEARTBEAT_MS = 30_000;
const STALE_MS = 3 * 60_000;

/** Jobs run inside the server process, so one that stopped reporting progress was interrupted. */
export function failStaleCodeGenerationJobs(scope: { workspaceId: unknown; projectId: unknown }) {
  return ProjectCodeGenerationJob.updateMany(
    {
      ...scope,
      status: { $in: ["pending", "processing"] },
      updatedAt: { $lt: new Date(Date.now() - STALE_MS) },
    },
    {
      $set: {
        status: "failed",
        failedAt: new Date(),
        errorCode: "CODE_GENERATION_INTERRUPTED",
        errorMessage: "Code generation was interrupted. Please try again.",
      },
    },
  );
}
