import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { createApp } from "../src/app";
import { LlmError, setLlmForTests } from "../src/llm";
import { ResponseCache } from "../src/llm/cache";
import { LlmLimiter } from "../src/llm/limiter";
import { LlmService, type CachedGenerate, type LlmServiceOptions } from "../src/llm/service";
import { AgentProposal } from "../src/models/AgentProposal";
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
let ownerToken: string;
let ownerId: string;
let workspaceId: string;

async function registerUser(prefix: string) {
  const email = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@test.local`;
  const response = await request(app)
    .post("/auth/register")
    .send({ name: prefix, email, password: "Password123!" });
  return { token: response.body.accessToken as string, userId: response.body.user.id as string };
}

async function makeTask(input: Record<string, unknown> = {}) {
  return Task.create({
    workspaceId,
    createdBy: ownerId,
    title: "Prepare release",
    description: "Ship the next version",
    ...input,
  });
}

function queueProposal(value: object) {
  const provider = new FakeProvider().queueGenerate(generated(value));
  setLlmForTests(makeService(provider));
  return provider;
}

function propose(taskIds: string[], token = ownerToken) {
  return request(app)
    .post("/ai/agent/propose")
    .set("Authorization", `Bearer ${token}`)
    .send({ workspaceId, taskIds });
}

function approve(proposal: { id: string }, idempotencyKey: string, token = ownerToken) {
  return request(app)
    .post("/ai/agent/approve")
    .set("Authorization", `Bearer ${token}`)
    .send({ proposalId: proposal.id, idempotencyKey });
}

beforeEach(async () => {
  app = createApp();
  const owner = await registerUser("AgentOwner");
  ownerToken = owner.token;
  ownerId = owner.userId;
  const membership = await WorkspaceMember.findOne({ userId: ownerId });
  if (!membership) throw new Error("Expected the registered user's workspace membership");
  workspaceId = String(membership.workspaceId);
  await allowAi(workspaceId, ownerId);
});

afterEach(() => {
  setLlmForTests(null);
});

describe("POST /ai/agent/propose and /ai/agent/approve", () => {
  it("returns DiffView actions and makes no task changes before approval", async () => {
    const task = await makeTask();
    queueProposal({
      actions: [
        {
          taskId: String(task._id),
          tool: "generate_subtasks",
          description: "Break the release into steps",
          subtasks: [{ title: "Draft release notes" }],
        },
      ],
    });

    const response = await propose([String(task._id)]).expect(201);
    expect(response.body).toMatchObject({
      proposal: {
        actions: [
          {
            taskId: String(task._id),
            tool: "generate_subtasks",
            description: "Break the release into steps",
            taskTitle: "Prepare release",
            before: "(none)",
            after: "- [ ] Draft release notes",
          },
        ],
      },
      idempotencyKey: expect.any(String),
    });
    expect(response.body.proposal.actions[0]).toHaveProperty("id");
    const unchanged = await Task.findById(task._id);
    expect(unchanged?.subtasks).toHaveLength(0);
    expect(unchanged?.version).toBe(0);
  });

  it("returns 429 with a clear message when the AI limit is reached", async () => {
    const task = await makeTask();
    const provider = new FakeProvider().queueGenerate(
      new LlmError("quota", "Gemini daily quota reached"),
      new LlmError("quota", "Gemini daily quota reached"),
    );
    setLlmForTests(makeService(provider));

    const response = await propose([String(task._id)]);

    expect(response.status).toBe(429);
    expect(response.body.error).toEqual({
      code: "RATE_LIMITED",
      message: "The daily AI limit has been reached. It resets within 24 hours.",
    });
  });

  it("approves a generated-subtasks action once and treats a repeated key as a no-op", async () => {
    const task = await makeTask();
    queueProposal({
      actions: [
        {
          taskId: String(task._id),
          tool: "generate_subtasks",
          description: "Split the work",
          subtasks: [{ title: "Review requirements" }],
        },
      ],
    });
    const proposed = await propose([String(task._id)]).expect(201);
    const input = {
      id: proposed.body.proposal.id as string,
      idempotencyKey: proposed.body.idempotencyKey as string,
    };

    await approve(input, input.idempotencyKey).expect(200, {
      alreadyApproved: false,
      appliedActionIds: [proposed.body.proposal.actions[0].id],
      staleActionIds: [],
    });
    const updated = await Task.findById(task._id);
    expect(updated?.subtasks.map(({ title }) => title)).toEqual(["Review requirements"]);
    expect(updated?.embeddingStatus).toBe("dirty");
    expect(updated?.version).toBe(1);

    await approve(input, input.idempotencyKey).expect(200, { alreadyApproved: true });
    expect((await Task.findById(task._id))?.version).toBe(1);
  });

  it("applies a reschedule action to an overdue task", async () => {
    const task = await makeTask({ dueDate: new Date(Date.now() - 86_400_000) });
    const futureDate = new Date(Date.now() + 7 * 86_400_000).toISOString();
    queueProposal({
      actions: [
        {
          taskId: String(task._id),
          tool: "reschedule_overdue",
          description: "Move this overdue task to next week",
          dueDate: futureDate,
        },
      ],
    });
    const proposed = await propose([String(task._id)]).expect(201);
    await approve(proposed.body.proposal, proposed.body.idempotencyKey).expect(200);
    const updated = await Task.findById(task._id);
    expect(updated?.dueDate?.toISOString()).toBe(futureDate);
    expect(updated?.version).toBe(1);
  });

  it("expires the whole proposal when any target version is stale, without applying actions", async () => {
    const first = await makeTask();
    const second = await makeTask({ title: "Review launch" });
    queueProposal({
      actions: [
        {
          taskId: String(first._id),
          tool: "generate_subtasks",
          description: "Break down release work",
          subtasks: [{ title: "Write release notes" }],
        },
        {
          taskId: String(second._id),
          tool: "generate_subtasks",
          description: "Break down review work",
          subtasks: [{ title: "Check launch checklist" }],
        },
      ],
    });
    const proposed = await propose([String(first._id), String(second._id)]).expect(201);
    await request(app)
      .patch(`/workspaces/${workspaceId}/tasks/${second._id}`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ title: "Changed after proposal" })
      .expect(200);

    await approve(proposed.body.proposal, proposed.body.idempotencyKey).expect(409);
    expect((await Task.findById(first._id))?.subtasks).toHaveLength(0);
    expect((await Task.findById(first._id))?.version).toBe(0);
    const stored = await AgentProposal.findById(proposed.body.proposal.id);
    expect(stored?.status).toBe("expired");
  });

  it("rejects expired proposals and records their expired status", async () => {
    const task = await makeTask();
    queueProposal({
      actions: [
        {
          taskId: String(task._id),
          tool: "generate_subtasks",
          description: "Break down work",
          subtasks: [{ title: "Start work" }],
        },
      ],
    });
    const proposed = await propose([String(task._id)]).expect(201);
    await AgentProposal.updateOne(
      { _id: proposed.body.proposal.id },
      { $set: { expiresAt: new Date(0) } },
    );

    await approve(proposed.body.proposal, proposed.body.idempotencyKey).expect(409);
    expect((await AgentProposal.findById(proposed.body.proposal.id))?.status).toBe("expired");
    expect((await Task.findById(task._id))?.subtasks).toHaveLength(0);
  });

  it("rejects viewers from proposing and approving", async () => {
    const task = await makeTask();
    queueProposal({
      actions: [
        {
          taskId: String(task._id),
          tool: "generate_subtasks",
          description: "Break down work",
          subtasks: [{ title: "Start work" }],
        },
      ],
    });
    const proposed = await propose([String(task._id)]).expect(201);
    const viewer = await registerUser("AgentViewer");
    await WorkspaceMember.create({ workspaceId, userId: viewer.userId, role: "viewer" });

    await propose([String(task._id)], viewer.token).expect(403);
    await approve(proposed.body.proposal, proposed.body.idempotencyKey, viewer.token).expect(403);
  });

  it("allows a workspace member to propose and approve", async () => {
    const task = await makeTask();
    const member = await registerUser("AgentMember");
    await WorkspaceMember.create({ workspaceId, userId: member.userId, role: "member" });
    await allowAi(workspaceId, member.userId);
    queueProposal({
      actions: [
        {
          taskId: String(task._id),
          tool: "generate_subtasks",
          description: "Break down work",
          subtasks: [{ title: "Start work" }],
        },
      ],
    });

    const proposed = await propose([String(task._id)], member.token).expect(201);
    await approve(proposed.body.proposal, proposed.body.idempotencyKey, member.token).expect(200);
    expect((await Task.findById(task._id))?.subtasks).toHaveLength(1);
  });

  it("does not allow approval from another workspace", async () => {
    const task = await makeTask();
    queueProposal({
      actions: [
        {
          taskId: String(task._id),
          tool: "generate_subtasks",
          description: "Break down work",
          subtasks: [{ title: "Start work" }],
        },
      ],
    });
    const proposed = await propose([String(task._id)]).expect(201);
    const outsider = await registerUser("AgentOutsider");

    await approve(proposed.body.proposal, proposed.body.idempotencyKey, outsider.token).expect(404);
    expect((await Task.findById(task._id))?.subtasks).toHaveLength(0);
  });

  it("rejects approval with a different idempotency key", async () => {
    const task = await makeTask();
    queueProposal({
      actions: [
        {
          taskId: String(task._id),
          tool: "generate_subtasks",
          description: "Break down work",
          subtasks: [{ title: "Start work" }],
        },
      ],
    });
    const proposed = await propose([String(task._id)]).expect(201);

    await approve(proposed.body.proposal, randomUUID()).expect(409);
    expect((await Task.findById(task._id))?.subtasks).toHaveLength(0);
  });
});
