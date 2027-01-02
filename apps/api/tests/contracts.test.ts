import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import {
  agentApproveResponseSchema,
  agentProposalResponseSchema,
  aiUsageResponseSchema,
  authResponseSchema,
  parseTaskResponseSchema,
  subtasksResponseSchema,
  taskStatsResponseSchema,
} from "@tasksight/shared";
import { createApp } from "../src/app";
import { setLlmForTests } from "../src/llm";
import { ResponseCache } from "../src/llm/cache";
import { LlmLimiter } from "../src/llm/limiter";
import { LlmService, type CachedGenerate, type LlmServiceOptions } from "../src/llm/service";
import { Task } from "../src/models/Task";
import { WorkspaceMember } from "../src/models/WorkspaceMember";
import { allowAi } from "./helpers/aiAccess";
import { FakeProvider } from "./helpers/fakeProvider";

function makeService(provider: FakeProvider, overrides: Partial<LlmServiceOptions> = {}) {
  return new LlmService({
    provider,
    limiter: new LlmLimiter({}),
    cache: new ResponseCache<CachedGenerate>(10, 60_000),
    textModel: "main",
    fallbackModel: "fallback",
    embedModel: "embedding",
    userDailyQuota: 100,
    userDailyEmbeds: 200,
    ...overrides,
  });
}

function generated(value: object) {
  return { text: JSON.stringify(value), model: "main", tokensIn: 10, tokensOut: 20 };
}

let app: Express;
let token: string;
let userId: string;
let workspaceId: string;

async function createTask(title: string) {
  return Task.create({ workspaceId, createdBy: userId, title });
}

beforeEach(async () => {
  app = createApp();
  const registration = await request(app)
    .post("/auth/register")
    .send({
      name: "Contract",
      email: `contract_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@test.local`,
      password: "Password123!",
    });
  const auth = authResponseSchema.parse(registration.body);
  token = auth.accessToken;
  userId = auth.user.id;
  const membership = await WorkspaceMember.findOne({ userId });
  if (!membership) throw new Error("Expected the registered user's workspace membership");
  workspaceId = String(membership.workspaceId);
  await allowAi(workspaceId, userId);
  setLlmForTests(makeService(new FakeProvider()));
});

afterEach(() => {
  setLlmForTests(null);
});

describe("AI and task stats response contracts", () => {
  it("returns a parse-task response matching the shared schema", async () => {
    const provider = new FakeProvider().queueGenerate(
      generated({
        title: "Prepare the report",
        priority: "high",
        dueDate: "2026-12-10",
        labels: ["work"],
      }),
    );
    setLlmForTests(makeService(provider));

    const response = await request(app)
      .post("/ai/parse-task")
      .set("Authorization", `Bearer ${token}`)
      .send({ text: "prepare the report", tz: "UTC", workspaceId })
      .expect(200);

    expect(parseTaskResponseSchema.safeParse(response.body).success).toBe(true);
  });

  it("returns no more than 30 subtasks in the shared response shape", async () => {
    const task = await createTask("Prepare launch");
    const provider = new FakeProvider().queueGenerate(
      generated({
        subtasks: Array.from({ length: 30 }, (_, index) => ({ title: `Step ${index + 1}` })),
      }),
    );
    setLlmForTests(makeService(provider));

    const response = await request(app)
      .post("/ai/subtasks")
      .set("Authorization", `Bearer ${token}`)
      .send({ taskId: String(task._id), workspaceId })
      .expect(200);

    expect(subtasksResponseSchema.safeParse(response.body).success).toBe(true);
    expect(response.body.subtasks).toHaveLength(30);
  });

  it("returns proposal and both approval outcomes matching the shared schemas", async () => {
    const task = await createTask("Prepare launch");
    const provider = new FakeProvider().queueGenerate(
      generated({
        actions: [
          {
            taskId: String(task._id),
            tool: "generate_subtasks",
            description: "Break launch work into steps",
            subtasks: [{ title: "Write launch notes" }],
          },
        ],
      }),
    );
    setLlmForTests(makeService(provider));

    const proposedResponse = await request(app)
      .post("/ai/agent/propose")
      .set("Authorization", `Bearer ${token}`)
      .send({ workspaceId, taskIds: [String(task._id)] })
      .expect(201);
    const proposed = agentProposalResponseSchema.safeParse(proposedResponse.body);
    expect(proposed.success).toBe(true);
    if (!proposed.success) return;
    const proposedAction = proposed.data.proposal.actions[0];
    if (!proposedAction) throw new Error("Expected a proposed action");

    const approveRequest = {
      proposalId: proposed.data.proposal.id,
      idempotencyKey: proposed.data.idempotencyKey,
    };
    const appliedResponse = await request(app)
      .post("/ai/agent/approve")
      .set("Authorization", `Bearer ${token}`)
      .send(approveRequest)
      .expect(200);
    const applied = agentApproveResponseSchema.safeParse(appliedResponse.body);
    expect(applied.success).toBe(true);
    if (!applied.success) return;
    expect(applied.data).toMatchObject({
      alreadyApproved: false,
      appliedActionIds: [proposedAction.id],
      staleActionIds: [],
    });

    const repeatedResponse = await request(app)
      .post("/ai/agent/approve")
      .set("Authorization", `Bearer ${token}`)
      .send(approveRequest)
      .expect(200);
    expect(agentApproveResponseSchema.safeParse(repeatedResponse.body).success).toBe(true);
    expect(repeatedResponse.body).toEqual({ alreadyApproved: true });
  });

  it("returns an AI usage response matching the shared schema", async () => {
    const response = await request(app)
      .get("/ai/usage")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect(aiUsageResponseSchema.safeParse(response.body).success).toBe(true);
  });

  it("returns task stats matching the shared schema", async () => {
    const response = await request(app)
      .get(`/workspaces/${workspaceId}/tasks/stats`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect(taskStatsResponseSchema.safeParse(response.body).success).toBe(true);
  });
});
