import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import type { Logger } from "pino";
import type { Env } from "../../config/env.js";
import { buildAuditRecord } from "../../database/audit/build-audit-record.js";
import { assertActiveWorkspaceMembership } from "../../database/tenant/tenant-access.js";
import { AppError } from "../../middleware/error-handler.js";
import { ProjectCodeGenerationJob } from "../code-generation/models/project-code-generation-job.model.js";
import { ProjectGeneratedArtifact } from "../code-generation/models/project-generated-artifact.model.js";
import { componentKey } from "../code-generation/package-xml.js";
import { ProjectTechnicalDesign } from "../project-analysis/models/project-technical-design.model.js";
import { ProjectUserStory } from "../project-analysis/models/project-user-story.model.js";
import { Project } from "../projects/project.model.js";
import { withExponentialBackoff } from "../salesforce/metadata/retry.js";
import {
  SalesforceConnection,
  type SalesforceConnectionDocument,
} from "../salesforce/salesforce-connection.model.js";
import { isSalesforceDeveloperEditionHost } from "../salesforce/salesforce-instance-url.js";
import type { createSalesforceService } from "../salesforce/salesforce.service.js";
import { StoryWorkspace, type StoryWorkspaceData } from "../story-workspace/story-workspace.model.js";
import type { StoryRef } from "../story-workspace/story-workspace.service.js";
import { User } from "../users/user.model.js";
import { buildDeploymentPackage, type DeploymentPackage, type SourceFile } from "./deployment-package.js";
import type { DeploymentMode, DeploymentProblem, DeploymentRun } from "./deployment.types.js";
import {
  createSalesforceDeployClient,
  type RemoteDeployStatus,
  type SalesforceDeployClient,
  type SalesforceDeployClientFactory,
} from "./salesforce-deploy.client.js";

type Deps = {
  env: Env;
  logger?: Logger;
  salesforce: ReturnType<typeof createSalesforceService>;
  createClient?: SalesforceDeployClientFactory;
  /** True while the assistant is working on this story's code. */
  isCodeBusy: (data: StoryWorkspaceData | null) => boolean;
};

type Scope = Pick<StoryWorkspaceData, "workspaceId" | "projectId" | "userStoryId">;

const HISTORY = 10;
const MAX_PROBLEMS = 50;
const MAX_WAIT_MS = 60 * 60 * 1000;
const CHECK_SALESFORCE = "Check Deployment Status in Salesforce Setup to see whether it finished.";

// Runs live in this process, so a "running" run missing here was interrupted by a restart.
const active = new Set<string>();

export function liveDeployment(run: DeploymentRun | undefined): DeploymentRun | undefined {
  if (run?.status !== "running" || active.has(run.id)) return run;
  return {
    ...run,
    status: "failed",
    errorMessage:
      run.phase === "deploying"
        ? `Lost track of this deployment after it was sent to Salesforce. ${CHECK_SALESFORCE}`
        : "This was interrupted before anything was deployed. Please try again.",
  };
}

export function findTargetOrg(workspaceId: mongoose.Types.ObjectId | string) {
  return SalesforceConnection.findOne({ workspaceId, connectionStatus: "active" }).sort({ lastConnectedAt: -1 });
}

export async function loadSourceFiles(scope: Scope): Promise<SourceFile[]> {
  const artifacts = await ProjectGeneratedArtifact.find(scope).sort({ packagePath: 1 });
  return artifacts.map((item) => ({
    id: String(item._id),
    kind: item.kind,
    apiName: item.apiName,
    parentObjectApiName: item.parentObjectApiName ?? undefined,
    fileName: item.fileName,
    packagePath: item.packagePath,
    language: item.language,
    content: item.content,
    action: item.action,
    status: item.status,
  }));
}

const orgName = (connection: SalesforceConnectionDocument) =>
  connection.connectionLabel || connection.organizationName;

function publicRun(run: DeploymentRun) {
  return { ...run, components: undefined, packageXml: undefined };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function createDeploymentService(deps: Deps) {
  const apiVersion = deps.env.SALESFORCE_API_VERSION;
  const pollMs = deps.env.NODE_ENV === "test" ? 20 : 2000;
  const createClient: SalesforceDeployClientFactory =
    deps.createClient ?? ((input) => createSalesforceDeployClient({ ...input, apiVersion }));

  async function load({ userId, workspaceId, projectId, storyId }: StoryRef) {
    await assertActiveWorkspaceMembership(userId, workspaceId);
    if (!mongoose.isValidObjectId(projectId) || !(await Project.exists({ _id: projectId, workspaceId }))) {
      throw new AppError("Project not found", 404);
    }
    const story = mongoose.isValidObjectId(storyId)
      ? await ProjectUserStory.findOne({ _id: storyId, workspaceId, projectId })
      : null;
    if (!story) throw new AppError("User story not found", 404);
    const scope: Scope = { workspaceId: story.workspaceId, projectId: story.projectId, userStoryId: story._id };
    return { story, scope };
  }

  const read = (scope: Scope) => StoryWorkspace.findOne(scope).lean<StoryWorkspaceData>();

  async function overview(scope: Scope) {
    const [files, data, connection] = await Promise.all([
      loadSourceFiles(scope),
      read(scope),
      findTargetOrg(scope.workspaceId),
    ]);
    const pkg = buildDeploymentPackage(files, apiVersion);
    const latest = liveDeployment(data?.deployment);
    const history = (data?.deploymentHistory ?? []).slice().reverse();
    return {
      manifest: {
        path: "manifest/package.xml",
        xml: pkg.packageXml,
        apiVersion,
        fingerprint: pkg.fingerprint,
        components: pkg.components,
        tests: pkg.tests,
      },
      org: connection
        ? {
            id: String(connection._id),
            name: orgName(connection),
            username: connection.username,
            environment: connection.environment,
            developerEdition: isSalesforceDeveloperEditionHost(new URL(connection.instanceUrl).hostname),
          }
        : null,
      latest: latest ? publicRun(latest) : null,
      history: history.map(publicRun),
      document: data?.codeDocument
        ? {
            content: data.codeDocument.content,
            generatedAt: data.codeDocument.generatedAt,
            stale: data.codeDocument.fingerprint !== pkg.fingerprint,
          }
        : null,
    };
  }

  async function requireReady(loaded: Awaited<ReturnType<typeof load>>) {
    const { story, scope } = loaded;
    if (story.completedAt) {
      throw new AppError("This user story is completed. Reopen it to make changes.", 409);
    }
    const design = await ProjectTechnicalDesign.findOne(scope).select("status");
    if (design?.status !== "approved") throw new AppError("Approve the solution design first", 400);
    const generating = await ProjectCodeGenerationJob.exists({
      workspaceId: scope.workspaceId,
      projectId: scope.projectId,
      technicalDesignIds: design._id,
      status: { $in: ["pending", "processing"] },
    });
    if (generating) throw new AppError("Wait for code generation to finish first", 409);
    const data = await read(scope);
    if (deps.isCodeBusy(data)) throw new AppError("Wait for the assistant to finish first", 409);
    if (liveDeployment(data?.deployment)?.status === "running") {
      throw new AppError("A validation or deployment is already running for this story", 409);
    }
    return data;
  }

  /** Opens a client and retries once with a fresh token when the session has expired. */
  async function connect(ref: StoryRef, connectionId: string) {
    const open = async () =>
      createClient(await deps.salesforce.ensureConnectionAccessToken(ref.workspaceId, ref.userId, connectionId));
    let client = await open();
    return async <T>(work: (client: SalesforceDeployClient) => Promise<T>): Promise<T> => {
      try {
        return await work(client);
      } catch (error) {
        if (!(error instanceof AppError) || error.statusCode !== 401) throw error;
        try {
          await deps.salesforce.refreshConnectionInternal(ref.workspaceId, connectionId);
        } catch {
          throw error;
        }
        client = await open();
        return work(client);
      }
    };
  }

  function toProblems(pkg: DeploymentPackage, status: RemoteDeployStatus): DeploymentProblem[] {
    return status.problems.slice(0, MAX_PROBLEMS).map((problem) => {
      const file = pkg.locate(problem.fileName, problem.component);
      // Line numbers in merged object files don't match the generated source.
      const line = file && !problem.fileName?.includes("objects/") ? problem.line : undefined;
      return {
        component: problem.component,
        message: problem.message.slice(0, 2000),
        ...(file ? { artifactId: file.id } : {}),
        ...(line ? { line } : {}),
      };
    });
  }

  async function execute(ref: StoryRef, scope: Scope, initial: DeploymentRun, pkg: DeploymentPackage) {
    let run = initial;
    const owned = { ...scope, "deployment.id": run.id };
    const update = async (patch: Partial<DeploymentRun>) => {
      run = { ...run, ...patch };
      await StoryWorkspace.updateOne(owned, { $set: { deployment: run } });
    };
    const finish = async (patch: Partial<DeploymentRun>) => {
      run = { ...run, ...patch, finishedAt: new Date().toISOString() };
      await StoryWorkspace.updateOne(owned, {
        $set: { deployment: run },
        $push: { deploymentHistory: { $each: [run], $slice: -HISTORY } },
      });
      deps.logger?.info(
        {
          audit: buildAuditRecord({
            actorId: ref.userId,
            workspaceId: ref.workspaceId,
            action: `salesforce.${run.mode}.${run.status}`,
            resourceType: "user_story",
            resourceId: ref.storyId,
            metadata: { connectionId: run.connectionId, validationId: run.validationId, deployId: run.deployId },
          }),
        },
        "Salesforce deployment finished",
      );
    };

    try {
      if (pkg.problems.length > 0) {
        await finish({ status: "failed", problems: pkg.problems.slice(0, MAX_PROBLEMS) });
        return;
      }

      const call = await connect(ref, run.connectionId);
      const status = (id: string, details: boolean) =>
        withExponentialBackoff(() => call((client) => client.checkStatus(id, details)), {
          maxAttempts: 5,
          initialDelayMs: pollMs,
        });

      const submit = async (checkOnly: boolean) => {
        await update({ phase: checkOnly ? "validating" : "deploying", progress: undefined });
        // Never retried: a repeated submit could deploy twice.
        const id = await call((client) => client.deploy(pkg.zip, { checkOnly, tests: pkg.tests }));
        await update(checkOnly ? { validationId: id } : { deployId: id });

        const deadline = Date.now() + MAX_WAIT_MS;
        let delay = pollMs;
        for (;;) {
          await sleep(delay);
          delay = Math.min(delay * 1.3, 10_000);
          const current = await status(id, false);
          const { componentsDone, componentsTotal, testsDone, testsTotal } = current;
          const progress = { componentsDone, componentsTotal, testsDone, testsTotal };
          if (current.done) {
            await update({ progress });
            return current.success ? current : status(id, true);
          }
          if (JSON.stringify(progress) !== JSON.stringify(run.progress)) await update({ progress });
          if (Date.now() > deadline) {
            throw new AppError("Salesforce is taking too long to respond.", 504);
          }
        }
      };

      const failWith = (result: RemoteDeployStatus) => {
        const problems = toProblems(pkg, result);
        return finish({
          status: "failed",
          problems,
          errorMessage:
            result.errorMessage ??
            (problems.length === 0 ? `Salesforce reported the status "${result.status || "Failed"}".` : undefined),
        });
      };

      const validation = await submit(true);
      if (!validation.success) {
        await failWith(validation);
        return;
      }
      if (run.mode === "deploy") {
        // The same bytes that passed validation are deployed.
        const deployment = await submit(false);
        if (!deployment.success) {
          await failWith(deployment);
          return;
        }
      }
      await finish({ status: "succeeded" });
    } catch (error) {
      const message = error instanceof AppError ? error.message : "Something went wrong while contacting Salesforce.";
      if (!(error instanceof AppError)) deps.logger?.error({ err: error }, "Salesforce deployment failed");
      const uncertain =
        run.phase === "deploying" && (run.deployId || !(error instanceof AppError) || error.statusCode >= 500);
      await finish({ status: "failed", errorMessage: uncertain ? `${message} ${CHECK_SALESFORCE}` : message });
    }
  }

  async function start(
    ref: StoryRef,
    input: { mode: DeploymentMode; connectionId: string; fingerprint: string },
  ) {
    const loaded = await load(ref);
    const { scope } = loaded;
    const data = await requireReady(loaded);

    const connection = await findTargetOrg(scope.workspaceId);
    if (!connection) throw new AppError("Connect a Salesforce org first", 400);
    if (String(connection._id) !== input.connectionId) {
      throw new AppError("The connected Salesforce org changed. Review the target org and try again.", 409);
    }
    const pkg = buildDeploymentPackage(await loadSourceFiles(scope), apiVersion);
    if (pkg.components.length === 0) throw new AppError("There are no components to deploy", 400);
    if (pkg.fingerprint !== input.fingerprint) {
      throw new AppError("The files changed since you opened them. Review the latest version and try again.", 409);
    }

    if (!data) {
      try {
        await StoryWorkspace.updateOne(
          { userStoryId: scope.userStoryId },
          { $setOnInsert: { ...scope, tasks: {}, chats: {}, records: [], tests: [] } },
          { upsert: true },
        );
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error;
      }
    }

    const user = await User.findById(ref.userId).select("fullName");
    const run: DeploymentRun = {
      id: randomUUID(),
      mode: input.mode,
      status: "running",
      phase: "checking",
      fingerprint: pkg.fingerprint,
      connectionId: input.connectionId,
      orgName: orgName(connection),
      environment: connection.environment,
      author: user?.fullName,
      componentCount: pkg.components.length,
      components: pkg.components.map((item) => `${item.type}:${item.member}`),
      packageXml: pkg.packageXml,
      problems: [],
      startedAt: new Date().toISOString(),
    };
    active.add(run.id);
    const claimed = await StoryWorkspace.updateOne(
      { ...scope, "deployment.id": data?.deployment?.id ?? { $exists: false } },
      { $set: { deployment: run } },
    );
    if (claimed.modifiedCount === 0) {
      active.delete(run.id);
      throw new AppError("A validation or deployment is already running for this story", 409);
    }

    void execute(ref, scope, run, pkg)
      .catch((error: unknown) => deps.logger?.error({ err: error }, "Could not save deployment result"))
      .finally(() => active.delete(run.id));

    return overview(scope);
  }

  /** Includes or excludes the whole component a file belongs to. */
  async function setIncluded(ref: StoryRef, artifactId: string, included: boolean) {
    const loaded = await load(ref);
    await requireReady(loaded);
    const files = await loadSourceFiles(loaded.scope);
    const target = files.find((file) => file.id === artifactId);
    if (!target) throw new AppError("Generated artifact not found", 404);
    if (target.action === "reuse") throw new AppError("Reused components are never deployed", 400);
    const ids = files.filter((file) => componentKey(file) === componentKey(target)).map((file) => file.id);
    await ProjectGeneratedArtifact.updateMany(
      { ...loaded.scope, _id: { $in: ids }, ...(included ? { status: "rejected" } : {}) },
      {
        $set: {
          status: included ? "draft" : "rejected",
          reviewedAt: new Date(),
          reviewedBy: new mongoose.Types.ObjectId(ref.userId),
        },
      },
    );
    return overview(loaded.scope);
  }

  return {
    get: async (ref: StoryRef) => overview((await load(ref)).scope),
    start,
    setIncluded,
  };
}
