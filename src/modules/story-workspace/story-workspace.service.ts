import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import type { Logger } from "pino";
import { redactSecrets } from "../../config/ai-secrets.js";
import type { Env } from "../../config/env.js";
import { assertActiveWorkspaceMembership } from "../../database/tenant/tenant-access.js";
import { AppError } from "../../middleware/error-handler.js";
import { ProjectCodeGenerationJob } from "../code-generation/models/project-code-generation-job.model.js";
import { ProjectGeneratedArtifact } from "../code-generation/models/project-generated-artifact.model.js";
import { ProjectGeneratedArtifactVersion } from "../code-generation/models/project-generated-artifact-version.model.js";
import { buildDeploymentPackage } from "../deployment/deployment-package.js";
import { liveDeployment, loadSourceFiles } from "../deployment/deployment.service.js";
import {
  createAnalysisAiClient,
  resolveAnalysisAiProvider,
} from "../organization-analysis/analysis-ai.js";
import type { ClaudeClient } from "../organization-analysis/claude.client.js";
import { ProjectRequirementAnalysis } from "../project-analysis/models/project-requirement-analysis.model.js";
import { ProjectTechnicalDesignJob } from "../project-analysis/models/project-technical-design-job.model.js";
import { ProjectTechnicalDesignVersion } from "../project-analysis/models/project-technical-design-version.model.js";
import {
  ProjectTechnicalDesign,
  type ProjectTechnicalDesignDocument,
} from "../project-analysis/models/project-technical-design.model.js";
import { ProjectUserStory } from "../project-analysis/models/project-user-story.model.js";
import { toPublicUserStory } from "../project-analysis/project-analysis.mapper.js";
import {
  buildSalesforceComponentInventory,
  emptySalesforceComponentInventory,
} from "../project-analysis/salesforce-component-inventory.js";
import { parseTechnicalDesignResponse } from "../project-analysis/technical-design.prompt.js";
import { finalizeTechnicalDesignResult } from "../project-analysis/technical-design.reconcile.js";
import type { TechnicalDesignResult } from "../project-analysis/technical-design.types.js";
import { Project } from "../projects/project.model.js";
import { SalesforceConnection } from "../salesforce/salesforce-connection.model.js";
import { User } from "../users/user.model.js";
import { StoryWorkspace, type StoryWorkspaceData } from "./story-workspace.model.js";
import {
  applyTestResults,
  buildChatPrompt,
  buildDocumentPrompt,
  parseDocument,
  buildRecordsPrompt,
  buildTestRunPrompt,
  buildTestsPrompt,
  mergeDesignChanges,
  parseAiObject,
  parseChatReply,
  parseFileChanges,
  parseRecordSets,
  parseScenarios,
} from "./story-workspace.prompt.js";
import {
  WORKSPACE_SECTIONS,
  type ChatMessage,
  type DataRecordSet,
  type TestScenario,
  type WorkspaceSection,
  type WorkspaceTask,
} from "./story-workspace.types.js";

export type StoryRef = { userId: string; workspaceId: string; projectId: string; storyId: string };

type Deps = {
  env: Env;
  logger?: Logger;
  createClaude?: (input: { apiKey: string; model: string }) => ClaudeClient;
};

type Ai = (prompt: { system: string; user: string }) => Promise<string>;
type Update = Record<string, unknown>;

const MAX_MESSAGES = 100;
const CONTEXT_CHARS = 90_000;
const RUNNING = { $in: ["pending", "processing"] };

function clip(value: string, max: number) {
  return value.length > max ? `${value.slice(0, max)}\n[truncated]` : value;
}

function plainResult(design: ProjectTechnicalDesignDocument): TechnicalDesignResult {
  return JSON.parse(JSON.stringify(design.result)) as TechnicalDesignResult;
}

function chatPush(section: WorkspaceSection, message: ChatMessage) {
  return { [`chats.${section}`]: { $each: [message], $slice: -MAX_MESSAGES } };
}

export function createStoryWorkspaceService(deps: Deps) {
  // Tasks live in this process, so a "processing" task missing here was interrupted by a restart.
  const active = new Set<string>();

  function liveTask(task: WorkspaceTask | undefined): WorkspaceTask | undefined {
    if (task?.status === "processing" && !active.has(task.id)) {
      return { ...task, status: "failed", errorMessage: "This was interrupted. Please try again." };
    }
    return task;
  }

  async function load(ref: StoryRef) {
    const { userId, workspaceId, projectId, storyId } = ref;
    await assertActiveWorkspaceMembership(userId, workspaceId);
    if (!mongoose.isValidObjectId(projectId) || !(await Project.exists({ _id: projectId, workspaceId }))) {
      throw new AppError("Project not found", 404);
    }
    const story = mongoose.isValidObjectId(storyId)
      ? await ProjectUserStory.findOne({ _id: storyId, workspaceId, projectId })
      : null;
    if (!story) throw new AppError("User story not found", 404);
    const scope = { workspaceId: story.workspaceId, projectId: story.projectId, userStoryId: story._id };
    return { story, scope };
  }

  type Loaded = Awaited<ReturnType<typeof load>>;

  async function read(scope: Loaded["scope"]) {
    return StoryWorkspace.findOne(scope).lean<StoryWorkspaceData>();
  }

  async function ensure(scope: Loaded["scope"]) {
    try {
      await StoryWorkspace.updateOne(
        { userStoryId: scope.userStoryId },
        { $setOnInsert: { ...scope, tasks: {}, chats: {}, records: [], tests: [] } },
        { upsert: true },
      );
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
    }
    return (await read(scope))!;
  }

  async function toPublic(scope: Loaded["scope"], data: StoryWorkspaceData | null) {
    const [design, connection] = await Promise.all([
      ProjectTechnicalDesign.findOne(scope).select("reviewedBy"),
      SalesforceConnection.findOne({ workspaceId: scope.workspaceId, connectionStatus: "active" })
        .sort({ lastConnectedAt: -1 })
        .select("organizationName connectionLabel environment"),
    ]);
    const reviewer = design?.reviewedBy ? await User.findById(design.reviewedBy).select("fullName") : null;
    const tasks: Partial<Record<WorkspaceSection, WorkspaceTask>> = {};
    for (const section of WORKSPACE_SECTIONS) {
      const task = liveTask(data?.tasks?.[section]);
      if (task) tasks[section] = task;
    }
    return {
      tasks,
      chats: Object.fromEntries(WORKSPACE_SECTIONS.map((section) => [section, data?.chats?.[section] ?? []])),
      records: data?.records ?? [],
      recordsNote: data?.recordsNote,
      tests: data?.tests ?? [],
      designReviewer: reviewer?.fullName,
      org: connection
        ? { name: connection.connectionLabel || connection.organizationName, environment: connection.environment }
        : undefined,
    };
  }

  async function getWorkspace(ref: StoryRef) {
    const { scope } = await load(ref);
    return toPublic(scope, await read(scope));
  }

  function assertIdle(data: StoryWorkspaceData | null, section: WorkspaceSection) {
    if (liveTask(data?.tasks?.[section])?.status === "processing") {
      throw new AppError("Please wait for the current request to finish", 409);
    }
  }

  function assertOpen({ story }: Loaded) {
    if (story.completedAt) {
      throw new AppError("This user story is completed. Reopen it to make changes.", 409);
    }
  }

  async function requireApprovedDesign(scope: Loaded["scope"]) {
    const design = await ProjectTechnicalDesign.findOne(scope);
    if (design?.status !== "approved") {
      throw new AppError("Approve the solution design first", 400);
    }
    return design;
  }

  async function isGenerating(scope: Loaded["scope"], section: WorkspaceSection) {
    const base = { workspaceId: scope.workspaceId, projectId: scope.projectId, status: RUNNING };
    if (section === "design") {
      return Boolean(await ProjectTechnicalDesignJob.exists({ ...base, userStoryIds: scope.userStoryId }));
    }
    if (section === "code" || section === "tests") {
      const design = await ProjectTechnicalDesign.findOne(scope).select("_id");
      return Boolean(
        design && (await ProjectCodeGenerationJob.exists({ ...base, technicalDesignIds: design._id })),
      );
    }
    return false;
  }

  async function startTask(
    loaded: Loaded,
    section: WorkspaceSection,
    kind: WorkspaceTask["kind"],
    work: (ai: Ai) => Promise<{ set?: Update; reply?: ChatMessage }>,
    options: { message?: ChatMessage; targetIds?: string[] } = {},
  ) {
    const { scope } = loaded;
    const selected = resolveAnalysisAiProvider(deps.env);
    const client = deps.createClaude
      ? deps.createClaude({ apiKey: selected.apiKey, model: selected.model })
      : createAnalysisAiClient(deps.env, selected, {
          timeoutMs: Math.max(deps.env.ORGANIZATION_ANALYSIS_TIMEOUT_MS, 180_000),
          maxTokens: 16_000,
        });
    const ai: Ai = (prompt) => client.completeJson({ ...prompt, maxTokens: 16_000 });

    const data = await ensure(scope);
    assertIdle(data, section);
    const previous = data.tasks?.[section]?.id;
    const task: WorkspaceTask = {
      id: randomUUID(),
      kind,
      status: "processing",
      ...(options.targetIds ? { targetIds: options.targetIds } : {}),
      startedAt: new Date().toISOString(),
    };
    const path = `tasks.${section}`;
    active.add(task.id);
    const claimed = await StoryWorkspace.updateOne(
      { ...scope, [`${path}.id`]: previous ?? { $exists: false } },
      {
        $set: { [path]: task },
        ...(options.message ? { $push: chatPush(section, options.message) } : {}),
      },
    );
    if (claimed.modifiedCount === 0) {
      active.delete(task.id);
      throw new AppError("Please wait for the current request to finish", 409);
    }

    const owned = { ...scope, [`${path}.id`]: task.id };
    void (async () => {
      try {
        const { set, reply } = await work(ai);
        await StoryWorkspace.updateOne(owned, {
          $set: { ...set, [path]: { ...task, status: "completed" } },
          ...(reply ? { $push: chatPush(section, reply) } : {}),
        });
      } catch (error) {
        const errorMessage = redactSecrets(
          error instanceof Error ? error.message : "The AI request failed",
          [selected.apiKey],
        );
        deps.logger?.error({ section, kind, error: errorMessage }, "Story workspace task failed");
        await StoryWorkspace.updateOne(owned, {
          $set: { [path]: { ...task, status: "failed", errorMessage } },
          ...(options.message ? { $pull: { [`chats.${section}`]: { id: options.message.id } } } : {}),
        });
      }
    })()
      .catch((error: unknown) => deps.logger?.error({ err: error }, "Could not save task result"))
      .finally(() => active.delete(task.id));

    return toPublic(scope, await read(scope));
  }

  async function loadInventory(scope: Loaded["scope"]) {
    const connection = await SalesforceConnection.findOne({
      workspaceId: scope.workspaceId,
      connectionStatus: "active",
    }).sort({ lastConnectedAt: -1 });
    return connection
      ? buildSalesforceComponentInventory({
          workspaceId: scope.workspaceId,
          salesforceConnectionId: connection._id,
        })
      : emptySalesforceComponentInventory();
  }

  async function buildContext(
    { story, scope }: Loaded,
    section: WorkspaceSection,
    data: StoryWorkspaceData | null,
    focusArtifactId?: string,
    completeFiles?: Set<string>,
  ) {
    const [project, design, artifacts, analysis] = await Promise.all([
      Project.findOne({ _id: scope.projectId, workspaceId: scope.workspaceId }),
      ProjectTechnicalDesign.findOne(scope),
      ProjectGeneratedArtifact.find(scope).sort({ packagePath: 1 }),
      ProjectRequirementAnalysis.findOne({
        workspaceId: scope.workspaceId,
        projectId: scope.projectId,
        status: "completed",
      }).sort({ createdAt: -1 }),
    ]);

    const parts = [
      `Project: ${project?.projectName ?? ""}\n${clip(project?.projectPrompt ?? "", 4000)}`,
      `User story:\n${JSON.stringify({
        storyId: story.storyId,
        title: story.title,
        status: story.status,
        userRole: story.userRole,
        statement: story.statement,
        description: story.description,
        acceptanceCriteria: story.acceptanceCriteria,
        dependencies: story.dependencies,
        assumptions: story.assumptions,
      })}`,
      design
        ? `Solution design (${design.status}):\n${clip(JSON.stringify(design.result), 25_000)}`
        : "Solution design: not generated yet.",
    ];
    if (section === "design" && analysis) {
      parts.push(`Requirement analysis:\n${clip(JSON.stringify(analysis.result), 10_000)}`);
    }
    if (section === "records" || section === "tests") {
      parts.push(`Data records:\n${clip(JSON.stringify(data?.records ?? []), 12_000)}`);
    }
    if (section === "tests") {
      parts.push(`Test scenarios:\n${clip(JSON.stringify(data?.tests ?? []), 15_000)}`);
    }

    if (section !== "design") {
      const files = artifacts
        .filter((file) => file.kind !== "apex_meta")
        .sort((a, b) => Number(b.id === focusArtifactId) - Number(a.id === focusArtifactId));
      let budget = CONTEXT_CHARS - parts.join("").length;
      const blocks = files.map((file, index) => {
        const share = Math.max(1500, Math.floor(budget / (files.length - index)));
        const limit = file.id === focusArtifactId ? Math.max(budget, 1500) : Math.max(share, 6000);
        const body = clip(file.content, Math.min(limit, Math.max(budget, 500)));
        budget -= body.length;
        if (body === file.content) completeFiles?.add(String(file._id));
        const focus = file.id === focusArtifactId ? " (currently open)" : "";
        return `### File ${file.fileName}${focus} [${file.kind}, action ${file.action}]\n${body}`;
      });
      parts.push(
        blocks.length > 0 ? `Generated files:\n${blocks.join("\n\n")}` : "Generated files: none yet.",
      );
    }
    if (section === "code" && artifacts.length > 0) {
      const pkg = buildDeploymentPackage(await loadSourceFiles(scope), deps.env.SALESFORCE_API_VERSION);
      parts.push(`Deployment manifest (package.xml, generated automatically):\n${clip(pkg.packageXml, 6000)}`);
      const run = liveDeployment(data?.deployment);
      if (run) {
        parts.push(
          `Latest ${run.mode === "deploy" ? "deployment" : "validation"} to ${run.orgName}: ${run.status} (phase: ${run.phase})${
            run.fingerprint === pkg.fingerprint ? "" : ", for an earlier version of the files"
          }.\n${clip([run.errorMessage, ...run.problems.map((p) => `${p.component}${p.line ? ` line ${p.line}` : ""}: ${p.message}`)].filter(Boolean).join("\n"), 8000)}`,
        );
      }
    }
    return parts.join("\n\n");
  }

  async function runTests(ai: Ai, loaded: Loaded, targets: TestScenario[], all: TestScenario[]) {
    const context = await buildContext(loaded, "code", null);
    const data = await read(loaded.scope);
    const full = `${context}\n\nData records:\n${clip(JSON.stringify(data?.records ?? []), 8000)}`;
    const evaluated = applyTestResults(targets, parseAiObject(await ai(buildTestRunPrompt(full, targets))));
    const byId = new Map(evaluated.map((item) => [item.id, item]));
    return { set: { tests: all.map((item) => byId.get(item.id) ?? item) } };
  }

  async function requireArtifacts(scope: Loaded["scope"]) {
    if (!(await ProjectGeneratedArtifact.exists(scope))) {
      throw new AppError("Generate the development output before running tests", 400);
    }
    if (await isGenerating(scope, "tests")) {
      throw new AppError("Wait for code generation to finish before running tests", 409);
    }
  }

  function assertNotDeploying(data: StoryWorkspaceData | null) {
    if (liveDeployment(data?.deployment)?.status === "running") {
      throw new AppError("Wait for the Salesforce validation or deployment to finish first", 409);
    }
  }

  async function generateDocument(ref: StoryRef) {
    const loaded = await load(ref);
    await requireApprovedDesign(loaded.scope);
    if (!(await ProjectGeneratedArtifact.exists(loaded.scope))) {
      throw new AppError("Generate the development output first", 400);
    }
    if (await isGenerating(loaded.scope, "code")) {
      throw new AppError("Wait for code generation to finish first", 409);
    }
    return startTask(loaded, "code", "generate", async (ai) => {
      const { fingerprint } = buildDeploymentPackage(
        await loadSourceFiles(loaded.scope),
        deps.env.SALESFORCE_API_VERSION,
      );
      const content = parseDocument(await ai(buildDocumentPrompt(await buildContext(loaded, "code", null))));
      return { set: { codeDocument: { content, fingerprint, generatedAt: new Date().toISOString() } } };
    });
  }

  async function generateRecords(ref: StoryRef) {
    const loaded = await load(ref);
    assertOpen(loaded);
    await requireApprovedDesign(loaded.scope);
    return startTask(loaded, "records", "generate", async (ai) => {
      const payload = parseAiObject(await ai(buildRecordsPrompt(await buildContext(loaded, "records", null))));
      if (!Array.isArray(payload.recordSets)) {
        throw new AppError("AI response did not include data records. Please try again.", 502);
      }
      const note = typeof payload.note === "string" ? payload.note.trim().slice(0, 2000) : "";
      return { set: { records: parseRecordSets(payload.recordSets), recordsNote: note } };
    });
  }

  async function saveRecords(ref: StoryRef, records: Array<Omit<DataRecordSet, "id"> & { id?: string }>) {
    const loaded = await load(ref);
    assertOpen(loaded);
    await requireApprovedDesign(loaded.scope);
    assertIdle(await ensure(loaded.scope), "records");
    await StoryWorkspace.updateOne(loaded.scope, {
      $set: { records: records.map((set) => ({ ...set, id: set.id || randomUUID() })) },
    });
    return toPublic(loaded.scope, await read(loaded.scope));
  }

  async function generateTests(ref: StoryRef) {
    const loaded = await load(ref);
    assertOpen(loaded);
    await requireApprovedDesign(loaded.scope);
    await requireArtifacts(loaded.scope);
    return startTask(loaded, "tests", "generate", async (ai) => {
      const context = await buildContext(loaded, "tests", { ...(await read(loaded.scope))!, tests: [] });
      const tests = parseScenarios(parseAiObject(await ai(buildTestsPrompt(context))).scenarios);
      if (tests.length === 0) {
        throw new AppError("AI response did not include test scenarios. Please try again.", 502);
      }
      // Keep the scenarios even if the first run fails.
      await StoryWorkspace.updateOne(loaded.scope, { $set: { tests } });
      return runTests(ai, loaded, tests, tests);
    });
  }

  async function startTestRun(ref: StoryRef, scenarioIds: string[] = []) {
    const loaded = await load(ref);
    assertOpen(loaded);
    await requireApprovedDesign(loaded.scope);
    await requireArtifacts(loaded.scope);
    const all = (await read(loaded.scope))?.tests ?? [];
    const targets = scenarioIds.length > 0 ? all.filter((item) => scenarioIds.includes(item.id)) : all;
    if (targets.length === 0) throw new AppError("No test scenarios to run", 400);
    return startTask(loaded, "tests", "run", (ai) => runTests(ai, loaded, targets, all), {
      targetIds: scenarioIds,
    });
  }

  async function deleteTest(ref: StoryRef, scenarioId: string) {
    const loaded = await load(ref);
    assertOpen(loaded);
    const data = await read(loaded.scope);
    assertIdle(data, "tests");
    const tests = data?.tests ?? [];
    if (!tests.some((item) => item.id === scenarioId)) throw new AppError("Test scenario not found", 404);
    await StoryWorkspace.updateOne(loaded.scope, {
      $set: { tests: tests.filter((item) => item.id !== scenarioId) },
    });
    return toPublic(loaded.scope, await read(loaded.scope));
  }

  async function lockReason(loaded: Loaded, section: WorkspaceSection) {
    if (loaded.story.completedAt) return "the user story is marked completed and must be reopened first.";
    const design = await ProjectTechnicalDesign.findOne(loaded.scope).select("status");
    if (section === "design") {
      if (!design) return "the solution design has not been generated yet.";
      if (design.status === "approved") {
        return 'the solution design is approved. The user must press "Edit Solution Design" first.';
      }
    } else if (design?.status !== "approved") {
      return "the solution design must be approved first.";
    } else if (section === "code" && !(await ProjectGeneratedArtifact.exists(loaded.scope))) {
      return "no development output has been generated yet.";
    }
    if (await isGenerating(loaded.scope, section)) return "generation is still running.";
    if (section === "code" && liveDeployment((await read(loaded.scope))?.deployment)?.status === "running") {
      return "a Salesforce validation or deployment is running.";
    }
    return undefined;
  }

  async function applyDesignChanges(loaded: Loaded, design: ProjectTechnicalDesignDocument, changes: Update) {
    const current = plainResult(design);
    const { merged, componentsChanged } = mergeDesignChanges(current, changes);
    let unchanged = false;
    try {
      unchanged =
        JSON.stringify(merged) === JSON.stringify(parseTechnicalDesignResponse(JSON.stringify(current)));
    } catch {
      // Older designs may not round-trip; treat the change as new.
    }
    if (unchanged) return false;
    const { story, scope } = loaded;
    const result = componentsChanged || changes.acceptanceCriteriaMappings
      ? finalizeTechnicalDesignResult(merged, await loadInventory(scope), {
          storyId: story.storyId,
          title: current.storyTitle,
          description: current.storyDescription,
          acceptanceCriteria: current.acceptanceCriteria,
        })
      : merged;
    result.inventoryCorrections = [...new Set(result.inventoryCorrections)].slice(0, 40);

    const fresh = await ProjectTechnicalDesign.findOne(scope);
    if (!fresh || fresh.status === "approved" || fresh.updatedAt.getTime() !== design.updatedAt.getTime()) {
      throw new AppError("The solution design changed while the assistant was working. Please try again.", 409);
    }
    await ProjectTechnicalDesignVersion.create({
      ...scope,
      designId: fresh._id,
      storyId: fresh.storyId,
      version: fresh.version,
      status: fresh.status,
      sourceFingerprint: fresh.sourceFingerprint,
      modelId: fresh.modelId,
      provider: fresh.provider,
      jobId: fresh.jobId,
      result: current,
      archivedAt: new Date(),
    });
    fresh.version += 1;
    fresh.result = result;
    fresh.status = "draft";
    fresh.editedAt = new Date();
    fresh.markModified("result");
    await fresh.save();
    return true;
  }

  async function applyFileChanges(
    loaded: Loaded,
    changes: Update,
    seen: Map<string, number>,
    completeFiles: Set<string>,
  ) {
    const files = parseFileChanges(changes);
    if (files.length === 0) throw new AppError("The suggested change did not include any file content.", 502);
    const artifacts = await ProjectGeneratedArtifact.find(loaded.scope);
    const edits = files.map((file) => {
      const artifact = artifacts.find(
        (item) => item.fileName === file.fileName || item.packagePath === file.fileName,
      );
      if (!artifact) throw new AppError(`The assistant tried to edit an unknown file: ${file.fileName}`, 502);
      if (artifact.action === "reuse") {
        throw new AppError(`${artifact.fileName} is reused from the org and cannot be changed`, 400);
      }
      if (!completeFiles.has(String(artifact._id))) {
        throw new AppError(
          `Open ${artifact.fileName} and ask again so the assistant can read the whole file. Very large files must be edited directly.`,
          400,
        );
      }
      if (file.content.length > 500_000) throw new AppError(`${artifact.fileName} is too large`, 400);
      if (seen.get(artifact.id) !== artifact.updatedAt.getTime()) {
        throw new AppError(`${artifact.fileName} changed while the assistant was working. Please try again.`, 409);
      }
      return { artifact, content: file.content };
    });
    for (const { artifact, content } of edits) {
      await ProjectGeneratedArtifactVersion.create({
        workspaceId: artifact.workspaceId,
        projectId: artifact.projectId,
        artifactId: artifact._id,
        technicalDesignId: artifact.technicalDesignId,
        version: artifact.version,
        status: artifact.status,
        action: artifact.action,
        packagePath: artifact.packagePath,
        content: artifact.content,
        originalContent: artifact.originalContent,
        sourceFingerprint: artifact.sourceFingerprint,
        modelId: artifact.modelId,
        provider: artifact.provider,
        jobId: artifact.jobId,
        archivedAt: new Date(),
      });
      artifact.version += 1;
      artifact.content = content;
      artifact.status = "draft";
      artifact.editedAt = new Date();
      await artifact.save();
    }
  }

  async function sendMessage(
    ref: StoryRef,
    input: { section: WorkspaceSection; message: string; artifactId?: string },
  ) {
    const loaded = await load(ref);
    const { scope } = loaded;
    const { section } = input;
    const [data, user] = await Promise.all([read(scope), User.findById(ref.userId).select("fullName")]);
    const history = data?.chats?.[section] ?? [];

    return startTask(
      loaded,
      section,
      "chat",
      async (ai) => {
        const lockedReason = await lockReason(loaded, section);
        const design = await ProjectTechnicalDesign.findOne(scope);
        const seen = new Map(
          (await ProjectGeneratedArtifact.find(scope).select("updatedAt")).map((item) => [
            String(item._id),
            item.updatedAt.getTime(),
          ]),
        );
        const completeFiles = new Set<string>();
        const context = await buildContext(loaded, section, data, input.artifactId, completeFiles);
        const { reply, changes } = parseChatReply(
          await ai(buildChatPrompt({ section, context, history, message: input.message, lockedReason })),
        );
        const message: ChatMessage = {
          id: randomUUID(),
          role: "assistant",
          content: reply,
          createdAt: new Date().toISOString(),
        };
        if (!changes || lockedReason) return { reply: message };

        const now = await load(ref);
        const lateLock = await lockReason(now, section);
        if (lateLock) throw new AppError(`The change was not applied: ${lateLock}`, 409);

        let set: Update | undefined;
        if (section === "design") {
          if (!(await applyDesignChanges(now, design!, changes))) return { reply: message };
        } else if (section === "code") {
          await applyFileChanges(now, changes, seen, completeFiles);
        } else if (section === "records") {
          if (!Array.isArray(changes.recordSets)) {
            throw new AppError("The suggested change did not include data records.", 502);
          }
          set = { records: parseRecordSets(changes.recordSets) };
        } else {
          if (!Array.isArray(changes.scenarios)) {
            throw new AppError("The suggested change did not include test scenarios.", 502);
          }
          set = { tests: parseScenarios(changes.scenarios, data?.tests ?? []) };
        }
        return { set, reply: { ...message, applied: true } };
      },
      {
        message: {
          id: randomUUID(),
          role: "user",
          content: input.message,
          author: user?.fullName,
          createdAt: new Date().toISOString(),
        },
      },
    );
  }

  async function clearChat(ref: StoryRef, section: WorkspaceSection) {
    const { scope } = await load(ref);
    assertIdle(await read(scope), section);
    await StoryWorkspace.updateOne(scope, { $set: { [`chats.${section}`]: [] } });
    return toPublic(scope, await read(scope));
  }

  async function setCompleted(ref: StoryRef, completed: boolean) {
    const { story, scope } = await load(ref);
    if (completed) {
      await requireApprovedDesign(scope);
      const data = await read(scope);
      for (const section of WORKSPACE_SECTIONS) assertIdle(data, section);
      assertNotDeploying(data);
      if (await isGenerating(scope, "code")) {
        throw new AppError("Wait for code generation to finish first", 409);
      }
    }
    story.completedAt = completed ? new Date() : undefined;
    story.completedBy = completed ? new mongoose.Types.ObjectId(ref.userId) : undefined;
    await story.save();
    return toPublicUserStory(story);
  }

  return {
    getWorkspace,
    generateDocument,
    isCodeBusy: (data: StoryWorkspaceData | null) => {
      const task = liveTask(data?.tasks?.code);
      return task?.status === "processing" && task.kind === "chat";
    },
    generateRecords,
    saveRecords,
    generateTests,
    startTestRun,
    deleteTest,
    sendMessage,
    clearChat,
    setCompleted,
  };
}
