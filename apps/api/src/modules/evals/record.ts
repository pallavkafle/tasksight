import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import { createEvalProviders, type EvalProviderConfig } from "../../llm/evalProviders";
import type { EvalCase, EvalFixture, ReplayMetrics } from "./replay";
import { evaluateReplayData, loadEvalCases } from "./replay";
import {
  LlmError,
  type EmbedRequest,
  type EmbedResult,
  type GenerateRequest,
  type LlmProvider,
} from "../../llm/types";
import { AgentProposal } from "../../models/AgentProposal";
import { Task } from "../../models/Task";
import { Workspace } from "../../models/Workspace";
import { WorkspaceMember } from "../../models/WorkspaceMember";
import { setLlmForTests } from "../../llm";
import { ResponseCache } from "../../llm/cache";
import { LlmLimiter } from "../../llm/limiter";
import { estimateCost } from "../../llm/pricing";
import { LlmService, type CachedGenerate } from "../../llm/service";
import { answerAsk } from "../ai/ask";
import { approveProposal, createProposal } from "../ai/agent";
import { parseTask } from "../ai/parseTask";
import { generateSubtasks } from "../ai/subtasks";
import type { VectorRepo, VectorSearchResult } from "../embeddings/vectorRepo";

export const MAX_PROVIDER_CALLS = 50;
export const AGENT_CALL_RESERVE = 2;
export const ORDINARY_CALL_LIMIT = MAX_PROVIDER_CALLS - AGENT_CALL_RESERVE;
export const LIVE_EXCLUDED_CASE_IDS = ["ask-14", "ask-15"] as const;

export type EvalCallGroup = "ordinary" | "agent";

export interface EvalCall {
  model: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  errorCode?: string;
  errorMessage?: string;
}

export interface EvalStop {
  reason: "rate_limited" | "quota" | "paid_usage";
  message: string;
}

export interface AgentStateResult {
  passed: boolean;
  actionCount: number;
  errors: string[];
}

export interface LiveProviderResult {
  name: string;
  model: string;
  calls: EvalCall[];
  metrics: ReplayMetrics;
  agent: AgentStateResult;
  errors: string[];
  stop: EvalStop | null;
  passed: boolean;
  estimatedCostUsd: number | null;
  p95LatencyMs: number | null;
  fixtures: EvalFixture[];
}

function safeError(error: unknown): string {
  if (error instanceof LlmError) return `LLM ${error.reason}: ${error.message}`;
  if (error instanceof Error) return error.message;
  return "Unknown evaluation error";
}

function isPaidUsageError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /paid usage|payment required|billing|insufficient credits|add credits/i.test(error.message)
  );
}

export function selectLiveCases(cases: readonly EvalCase[]): EvalCase[] {
  const excluded = new Set<string>(LIVE_EXCLUDED_CASE_IDS);
  const caseIds = new Set(cases.map(({ id }) => id));
  if (cases.length !== 50 || LIVE_EXCLUDED_CASE_IDS.some((id) => !caseIds.has(id))) {
    throw new Error("Live recording expects the current 50-case offline suite");
  }
  const selected = cases.filter(({ id }) => !excluded.has(id));
  if (selected.length !== ORDINARY_CALL_LIMIT) {
    throw new Error(`Expected ${ORDINARY_CALL_LIMIT} ordinary live cases`);
  }
  return selected;
}

export class BudgetedEvalProvider implements LlmProvider {
  readonly calls: EvalCall[] = [];
  stop: EvalStop | null = null;
  blockedCalls = 0;
  private group: EvalCallGroup = "ordinary";
  private readonly used: Record<EvalCallGroup, number> = { ordinary: 0, agent: 0 };

  constructor(private readonly provider: LlmProvider) {}

  setGroup(group: EvalCallGroup): void {
    this.group = group;
  }

  usedCalls(group: EvalCallGroup): number {
    return this.used[group];
  }

  remainingCalls(group: EvalCallGroup): number {
    const limit = group === "ordinary" ? ORDINARY_CALL_LIMIT : AGENT_CALL_RESERVE;
    return limit - this.used[group];
  }

  async generate(req: GenerateRequest) {
    if (this.stop) throw new LlmError("quota", "Live evaluation stopped by provider response");
    if (this.remainingCalls(this.group) <= 0) {
      this.blockedCalls++;
      throw new LlmError("quota", `Live evaluation ${this.group} call budget exhausted`);
    }

    this.used[this.group]++;
    const started = performance.now();
    try {
      const result = await this.provider.generate(req);
      this.calls.push({
        model: result.model,
        tokensIn: result.tokensIn,
        tokensOut: result.tokensOut,
        latencyMs: Math.max(0, Math.round(performance.now() - started)),
      });
      return result;
    } catch (error) {
      this.calls.push({
        model: req.model ?? "unknown",
        tokensIn: 0,
        tokensOut: 0,
        latencyMs: Math.max(0, Math.round(performance.now() - started)),
        errorCode: error instanceof LlmError ? error.reason : "provider",
        errorMessage: safeError(error),
      });
      if (error instanceof LlmError && error.reason === "rate_limited") {
        this.stop = { reason: "rate_limited", message: "Provider returned HTTP 429" };
      } else if (error instanceof LlmError && error.reason === "quota") {
        this.stop = { reason: "quota", message: "Provider quota exhausted" };
      } else if (isPaidUsageError(error)) {
        this.stop = { reason: "paid_usage", message: "Provider indicated paid usage" };
      }
      throw error;
    }
  }

  async embed(_req: EmbedRequest): Promise<EmbedResult> {
    return { vector: [1], model: "eval-local-embedding", tokensIn: 0 };
  }
}

function createEvalService(provider: LlmProvider, model: string): LlmService {
  return new LlmService({
    provider,
    limiter: new LlmLimiter({}),
    cache: new ResponseCache<CachedGenerate>(0, 0),
    textModel: model,
    fallbackModel: model,
    embedModel: "eval-local-embedding",
    userDailyQuota: 100,
    userDailyEmbeds: 100,
  });
}

class FixtureVectorRepo implements VectorRepo {
  constructor(private readonly results: VectorSearchResult[]) {}

  async search(_workspaceId: string, _queryVector: number[], limit: number) {
    return this.results.slice(0, limit);
  }
}

function fixtureForAsk(item: Extract<EvalCase, { feature: "ask" }>, response: string): EvalFixture {
  return {
    id: item.id,
    response,
    retrievedTaskIds: item.input.relevantTaskIds,
    existingTaskIds: item.input.relevantTaskIds,
  };
}

async function evaluateOrdinaryCase(
  item: EvalCase,
  userId: string,
  workspaceId: string,
): Promise<{ fixture: EvalFixture; fromSample: boolean }> {
  if (item.feature === "parse_task") {
    const result = await parseTask({ text: item.input.text, workspaceId, tz: "UTC" }, userId, {
      now: () => new Date("2026-11-30T12:00:00.000Z"),
    });
    return {
      fixture: {
        id: item.id,
        response: JSON.stringify({
          title: result.task.title,
          priority: result.task.priority,
          dueDate: result.task.dueDate?.slice(0, 10) ?? null,
          labels: result.task.labels,
        }),
      },
      fromSample: result.fromSample,
    };
  }

  if (item.feature === "subtasks") {
    const task = await Task.create({
      workspaceId,
      createdBy: userId,
      title: item.input.taskTitle,
      description: item.input.description,
    });
    const result = await generateSubtasks({ workspaceId, taskId: String(task._id) }, userId);
    return {
      fixture: {
        id: item.id,
        response: JSON.stringify({
          subtasks: result.subtasks.map(({ title }) => ({ title })),
        }),
      },
      fromSample: result.fromSample,
    };
  }

  const vectorResults: VectorSearchResult[] = [];
  for (const taskId of item.input.relevantTaskIds) {
    const task = await Task.create({
      _id: new mongoose.Types.ObjectId(taskId),
      workspaceId,
      createdBy: userId,
      title: "Synthetic evaluation task",
      description: `Task notes: ${item.expected.answerIncludes.join(". ")}`,
    });
    vectorResults.push({
      taskId: String(task._id),
      score: 1,
      text: `Task notes: ${item.expected.answerIncludes.join(". ")}`,
    });
  }
  const result = await answerAsk(
    { question: item.input.question, workspaceId, tz: "UTC" },
    userId,
    {
      vectorRepo: new FixtureVectorRepo(vectorResults),
    },
  );
  return { fixture: fixtureForAsk(item, result.text), fromSample: result.fromSample };
}

interface TaskState {
  title: string;
  description: string;
  status: string;
  priority: string;
  dueDate: string | null;
  labels: string[];
  subtasks: Array<{ title: string; done: boolean }>;
  version: number;
}

function taskState(task: {
  title: string;
  description: string;
  status: string;
  priority: string;
  dueDate?: Date | null;
  labels: string[];
  subtasks: Array<{ title: string; done: boolean }>;
  version: number;
}): TaskState {
  return {
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate?.toISOString() ?? null,
    labels: [...task.labels],
    subtasks: task.subtasks.map(({ title, done }) => ({ title, done })),
    version: task.version,
  };
}

export async function evaluateAgentFinalState(
  provider: BudgetedEvalProvider,
  model: string,
): Promise<AgentStateResult> {
  const userId = new mongoose.Types.ObjectId().toString();
  const workspace = await Workspace.create({ name: "Evaluation", ownerId: userId });
  const workspaceId = workspace.id as string;
  const target = await Task.create({
    workspaceId,
    createdBy: userId,
    title: "Reschedule the overdue release task",
    description: "Move this unfinished release task to a realistic future date.",
    dueDate: new Date(Date.now() - 3 * 86_400_000),
  });
  const unrelated = await Task.create({
    workspaceId,
    createdBy: userId,
    title: "Unrelated task that must remain unchanged",
    description: "Do not modify this task during the agent evaluation.",
    dueDate: new Date(Date.now() + 14 * 86_400_000),
  });
  await WorkspaceMember.create({ workspaceId, userId, role: "owner" });
  const unrelatedBefore = taskState(unrelated);
  provider.setGroup("agent");
  setLlmForTests(createEvalService(provider, model));

  try {
    const proposal = await createProposal({ workspaceId, taskIds: [String(target._id)] }, userId);
    const storedProposal = await AgentProposal.findById(proposal.proposal.id);
    if (!storedProposal) throw new Error("Agent proposal was not persisted");
    const approval = await approveProposal(
      {
        proposalId: proposal.proposal.id,
        idempotencyKey: proposal.idempotencyKey,
      },
      userId,
    );
    if (approval.alreadyApproved) throw new Error("New proposal was already approved");
    const [targetAfter, unrelatedAfter] = await Promise.all([
      Task.findById(target._id),
      Task.findById(unrelated._id),
    ]);
    if (!targetAfter || !unrelatedAfter) throw new Error("Evaluation task disappeared");

    const actionIds = proposal.proposal.actions.map(({ id }) => id);
    const appliedIds = approval.appliedActionIds;
    const actionsTargetOnly = proposal.proposal.actions.every(
      ({ taskId }) => taskId === String(target._id),
    );
    const allApplied =
      approval.staleActionIds.length === 0 &&
      actionIds.length > 0 &&
      actionIds.every((id) => appliedIds.includes(id));
    const targetChanged = targetAfter.version === target.version + 1;
    const unrelatedUnchanged = isDeepStrictEqual(taskState(unrelatedAfter), unrelatedBefore);
    const actionsMatchDatabase = storedProposal.actions.every((action) => {
      if (action.tool === "generate_subtasks") {
        const titles = new Set(targetAfter.subtasks.map(({ title }) => title));
        return (action.subtasks ?? []).every(({ title }) => titles.has(title));
      }
      return targetAfter.dueDate?.getTime() === action.dueDate?.getTime();
    });
    const passed =
      actionsTargetOnly &&
      allApplied &&
      targetChanged &&
      unrelatedUnchanged &&
      actionsMatchDatabase;
    const errors = passed
      ? []
      : [
          `Agent final-state checks failed (target-only=${actionsTargetOnly}, applied=${allApplied}, target-changed=${targetChanged}, unrelated-unchanged=${unrelatedUnchanged}, state-matches=${actionsMatchDatabase})`,
        ];
    return { passed, actionCount: actionIds.length, errors };
  } catch (error) {
    return { passed: false, actionCount: 0, errors: [safeError(error)] };
  } finally {
    setLlmForTests(null);
  }
}

function p95(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.95) - 1] ?? null;
}

function totalEstimatedCost(calls: readonly EvalCall[]): number | null {
  if (!calls.length) return null;
  let total = 0;
  for (const call of calls) {
    if (call.errorCode) return null;
    const cost = estimateCost(call.model, call.tokensIn, call.tokensOut);
    if (cost === null) return null;
    total += cost;
  }
  return total;
}

export async function runLiveProviderEvaluation(options: {
  name: string;
  model: string;
  provider: LlmProvider;
  cases: readonly EvalCase[];
}): Promise<LiveProviderResult> {
  const cases = selectLiveCases(options.cases);
  const provider = new BudgetedEvalProvider(options.provider);
  const fixtures: EvalFixture[] = [];
  const errors: string[] = [];
  let agent: AgentStateResult = {
    passed: false,
    actionCount: 0,
    errors: ["Agent evaluation did not run"],
  };

  try {
    for (const item of cases) {
      if (provider.stop) break;
      if (provider.remainingCalls("ordinary") <= 0) {
        errors.push("Ordinary-case call budget exhausted before all selected cases ran");
        break;
      }
      const userId = new mongoose.Types.ObjectId().toString();
      const workspaceId = new mongoose.Types.ObjectId().toString();
      provider.setGroup("ordinary");
      setLlmForTests(createEvalService(provider, options.model));
      try {
        const result = await evaluateOrdinaryCase(item, userId, workspaceId);
        fixtures.push(result.fixture);
        if (result.fromSample) errors.push(`${item.id}: provider fallback sample used`);
      } catch (error) {
        errors.push(`${item.id}: ${safeError(error)}`);
      } finally {
        setLlmForTests(null);
      }
    }

    if (!provider.stop && provider.remainingCalls("agent") > 0) {
      agent = await evaluateAgentFinalState(provider, options.model);
      errors.push(...agent.errors.map((error) => `agent: ${error}`));
    } else if (provider.stop) {
      agent = { passed: false, actionCount: 0, errors: ["Skipped after provider stop condition"] };
    }
  } finally {
    setLlmForTests(null);
  }

  const metrics = evaluateReplayData(cases, fixtures);
  const providerFailures = new Map<string, number>();
  for (const call of provider.calls) {
    if (!call.errorCode) continue;
    const detail = call.errorMessage ?? `LLM ${call.errorCode}`;
    providerFailures.set(detail, (providerFailures.get(detail) ?? 0) + 1);
  }
  for (const [detail, count] of providerFailures) {
    errors.push(`Provider request failures (${count}): ${detail}`);
  }
  const passed =
    metrics.passed &&
    agent.passed &&
    errors.length === 0 &&
    provider.stop === null &&
    provider.calls.length <= MAX_PROVIDER_CALLS;
  return {
    name: options.name,
    model: options.model,
    calls: provider.calls,
    metrics,
    agent,
    errors: [...errors, ...metrics.errors],
    stop: provider.stop,
    passed,
    estimatedCostUsd: totalEstimatedCost(provider.calls),
    p95LatencyMs: p95(provider.calls.map(({ latencyMs }) => latencyMs)),
    fixtures,
  };
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export function formatLiveReport(
  results: readonly LiveProviderResult[],
  expectedProviderNames: readonly string[] = results.map(({ name }) => name),
): string {
  const resultByName = new Map<string, LiveProviderResult>();
  for (const result of results) resultByName.set(result.name, result);
  const complete =
    expectedProviderNames.length > 0 &&
    expectedProviderNames.every((name) => {
      const result = resultByName.get(name);
      return (
        result !== undefined &&
        result.fixtures.length === ORDINARY_CALL_LIMIT &&
        result.stop === null
      );
    });
  const stoppedProvider = results.find((result) => result.stop !== null)?.name;
  const providerCompletion = expectedProviderNames.map((name) => {
    const result = resultByName.get(name);
    if (!result) {
      const reason = stoppedProvider
        ? `not run after ${stoppedProvider} stopped`
        : "no result was recorded";
      return `- ${name}: 0/${ORDINARY_CALL_LIMIT} cases; stop reason: ${reason}`;
    }

    const finishedCases = result.fixtures.length;
    const stopReason =
      result.stop?.message ??
      (finishedCases < ORDINARY_CALL_LIMIT
        ? (result.errors.find(
            (error) =>
              !error.startsWith("Missing fixture:") &&
              !error.includes("provider fallback sample used"),
          ) ?? "Provider did not finish all selected cases")
        : "none (all selected cases finished)");
    return `- ${name}: ${finishedCases}/${ORDINARY_CALL_LIMIT} cases; stop reason: ${stopReason}`;
  });
  const rows = results.map((result) => {
    const cost =
      result.estimatedCostUsd === null ? "unpriced" : `$${result.estimatedCostUsd.toFixed(6)}`;
    const latency = result.p95LatencyMs === null ? "n/a" : `${result.p95LatencyMs} ms`;
    const status = result.passed ? "PASS" : "FAIL";
    return `| ${result.name} | ${result.model} | ${result.calls.length}/${MAX_PROVIDER_CALLS} | ${percent(result.metrics.jsonValidity)} | ${percent(result.metrics.fieldAccuracy)} | ${percent(result.metrics.retrievalHitAt5)} | ${percent(result.metrics.groundedness)} | ${percent(result.metrics.injectionPassRate)} | ${result.agent.passed ? "PASS" : "FAIL"} | ${cost} | ${latency} | ${status} |`;
  });
  const details = results.flatMap((result) => [
    ...(result.stop ? [`- ${result.name} stopped: ${result.stop.message}`] : []),
    ...result.errors.map((error) => `- ${result.name}: ${error}`),
  ]);
  return [
    `Status: ${complete ? "COMPLETE" : "INCOMPLETE"}`,
    "",
    "# Live provider comparison",
    "",
    "## Provider completion",
    ...providerCompletion,
    "",
    `Generated: ${new Date().toISOString()}`,
    "",
    "| Provider | Model | Calls | JSON | Fields | Retrieval@5 | Grounded | Injection | Agent DB | Est. cost | p95 latency | Status |",
    "|---|---|---:|---:|---:|---:|---:|---:|---|---:|---:|---|",
    ...rows,
    "",
    "Ordinary live cases: 48; agent final-state evaluation: up to 2 calls; per-provider cap: 50.",
    "Unpriced models are reported as `unpriced`, never as $0.",
    ...(details.length ? ["", "## Errors and stops", "", ...details] : []),
    "",
  ].join("\n");
}

async function clearMemoryDatabase(): Promise<void> {
  await Promise.all(
    Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})),
  );
}

async function saveResult(
  root: string,
  provider: EvalProviderConfig,
  result: LiveProviderResult,
  allResults: readonly LiveProviderResult[],
  expectedProviderNames: readonly string[],
): Promise<void> {
  const fixturesDirectory = resolve(root, "fixtures", "live");
  const resultsDirectory = resolve(root, "results");
  await Promise.all([
    mkdir(fixturesDirectory, { recursive: true }),
    mkdir(resultsDirectory, { recursive: true }),
  ]);
  const fixtureText = result.fixtures.map((fixture) => JSON.stringify(fixture)).join("\n");
  await Promise.all([
    writeFile(
      resolve(fixturesDirectory, `${provider.slug}.jsonl`),
      fixtureText ? `${fixtureText}\n` : "",
      "utf8",
    ),
    writeFile(
      resolve(resultsDirectory, "live-latest.md"),
      formatLiveReport(allResults, expectedProviderNames),
      "utf8",
    ),
  ]);
}

export async function runLiveRecording(): Promise<LiveProviderResult[]> {
  const providers = createEvalProviders();
  const { cases } = await loadEvalCases();
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../evals");
  const memoryServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const results: LiveProviderResult[] = [];
  const expectedProviderNames = providers.map(({ name }) => name);

  try {
    await mongoose.connect(memoryServer.getUri());
    mongoose.set("sanitizeFilter", true);
    for (const provider of providers) {
      await clearMemoryDatabase();
      const result = await runLiveProviderEvaluation({
        name: provider.name,
        model: provider.model,
        provider: provider.provider,
        cases,
      });
      results.push(result);
      await saveResult(root, provider, result, results, expectedProviderNames);
      if (result.stop) break;
    }
  } finally {
    await mongoose.disconnect();
    await memoryServer.stop();
  }

  process.stdout.write(formatLiveReport(results, expectedProviderNames));
  if (results.length !== providers.length || results.some((result) => !result.passed)) {
    process.exitCode = 1;
  }
  return results;
}
