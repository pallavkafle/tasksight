import mongoose from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { AI_CONSENT_VERSION } from "@tasksight/shared";
import { createApp } from "../src/app";
import { env } from "../src/config/env";
import { setLlmForTests } from "../src/llm";
import { ResponseCache } from "../src/llm/cache";
import { LlmLimiter } from "../src/llm/limiter";
import { LlmService, type CachedGenerate } from "../src/llm/service";
import { RagChunk } from "../src/models/RagChunk";
import { Task } from "../src/models/Task";
import { User } from "../src/models/User";
import { Workspace } from "../src/models/Workspace";
import { WorkspaceMember } from "../src/models/WorkspaceMember";
import { MongoVectorRepo } from "../src/modules/embeddings/mongoVectorRepo";
import { processDirtyTasks } from "../src/modules/embeddings/worker";
import { FakeProvider } from "./helpers/fakeProvider";
import { makePerson, type Person } from "./helpers/people";

const vector = {
  vector: Array.from({ length: env.EMBED_DIMENSIONS }, () => 1),
  model: "embedding",
  tokensIn: 4,
};
const answer = (text: string) => ({ text, model: "main", tokensIn: 1, tokensOut: 1 });

let app: Express;
let owner: Person;
let member: Person;
let workspaceId: string;
let provider: FakeProvider;

const as = (person: Person, req: request.Test) => req.set("Authorization", person.auth);
const setAi = (person: Person, enabled: unknown) =>
  as(person, request(app).patch(`/workspaces/${workspaceId}/ai`)).send({ enabled });
const agree = (person: Person, body: object = { accepted: true, version: AI_CONSENT_VERSION }) =>
  as(person, request(app).put("/auth/me/ai-consent")).send(body);
const callsToGoogle = () => provider.generateCalls.length + provider.embedCalls.length;

const makeTask = (fields: object = {}) =>
  Task.create({ workspaceId, createdBy: owner.id, title: "Write the plan", ...fields });

/** One request to every route that can send something to the provider. */
async function tryEveryRoute(person: Person) {
  const taskId = String((await makeTask())._id);
  const bodies = {
    "/ai/parse-task": { text: "buy milk", workspaceId },
    "/ai/ask": { question: "What is due?", workspaceId },
    "/ai/subtasks": { taskId, workspaceId },
    "/ai/agent/propose": { workspaceId, taskIds: [taskId] },
  };
  const results = [];
  for (const [path, body] of Object.entries(bodies)) {
    const res = await as(person, request(app).post(path)).send(body);
    results.push({ path, status: res.status, reason: res.body.error?.details?.[0]?.path });
  }
  return results;
}

beforeEach(async () => {
  app = createApp();
  owner = await makePerson("Asha Rai");
  member = await makePerson("Ben Lee");
  const workspace = await Workspace.create({ name: "Team", ownerId: owner.id });
  workspaceId = workspace.id as string;
  await WorkspaceMember.create([
    { workspaceId, userId: owner.id, role: "owner" },
    { workspaceId, userId: member.id, role: "member" },
  ]);
  provider = new FakeProvider();
  setLlmForTests(
    new LlmService({
      provider,
      limiter: new LlmLimiter({}),
      cache: new ResponseCache<CachedGenerate>(0, 0),
      textModel: "main",
      fallbackModel: "main",
      embedModel: "embedding",
      userDailyQuota: 100,
      userDailyEmbeds: 200,
    }),
  );
});

afterEach(() => {
  setLlmForTests(null);
  vi.restoreAllMocks();
});

describe("nothing is sent without permission", () => {
  it("while the workspace has AI off, which is the default", async () => {
    await agree(owner).expect(200);
    for (const result of await tryEveryRoute(owner)) {
      expect(result).toMatchObject({ status: 403, reason: "ai.workspace" });
    }
    await processDirtyTasks(5);
    expect(callsToGoogle()).toBe(0);
  });

  it("while the person has not agreed", async () => {
    await setAi(owner, true).expect(200);
    for (const result of await tryEveryRoute(owner)) {
      expect(result).toMatchObject({ status: 403, reason: "ai.consent" });
    }
    expect(callsToGoogle()).toBe(0);
  });

  it("after the person withdraws, or when the notice has a newer version", async () => {
    await setAi(owner, true).expect(200);
    await agree(owner).expect(200);
    await agree(owner, { accepted: false, version: AI_CONSENT_VERSION }).expect(200);
    for (const result of await tryEveryRoute(owner)) expect(result.reason).toBe("ai.consent");

    await User.updateOne(
      { _id: owner.id },
      { $set: { aiConsent: { version: AI_CONSENT_VERSION - 1, acceptedAt: new Date() } } },
    );
    for (const result of await tryEveryRoute(owner)) expect(result.reason).toBe("ai.consent");
    expect(callsToGoogle()).toBe(0);
  });

  it("quick add cannot leave out the workspace", async () => {
    await agree(owner);
    const res = await as(owner, request(app).post("/ai/parse-task")).send({ text: "buy milk" });
    expect(res.status).toBe(400);
    expect(callsToGoogle()).toBe(0);
  });

  it("tells an outsider nothing about the AI setting", async () => {
    const outsider = await makePerson("Eve");
    for (const result of await tryEveryRoute(outsider)) {
      expect(result).toMatchObject({ status: 403, reason: undefined });
    }
  });
});

describe("the workspace switch", () => {
  it("belongs to owners, and is shown to members", async () => {
    await setAi(member, true).expect(403);
    await setAi(owner, "yes").expect(400);
    const res = await setAi(owner, true).expect(200);
    expect(res.body.workspace).toMatchObject({ id: workspaceId, aiEnabled: true });

    const list = await as(member, request(app).get("/workspaces")).expect(200);
    expect(list.body.workspaces[0].aiEnabled).toBe(true);
    const saved = await Workspace.findById(workspaceId);
    expect(String(saved?.aiChangedBy)).toBe(owner.id);
    expect(saved?.aiChangedAt).toBeInstanceOf(Date);
  });

  it("deletes the search data when turned off, and builds it again when turned on", async () => {
    await setAi(owner, true).expect(200);
    await makeTask();
    provider.queueEmbed(vector, vector);
    await processDirtyTasks(5);
    expect(await RagChunk.countDocuments({ workspaceId })).toBe(1);

    await setAi(owner, false).expect(200);
    expect(await RagChunk.countDocuments({ workspaceId })).toBe(0);
    expect(await Task.countDocuments({ workspaceId })).toBe(1);
    await processDirtyTasks(5);
    expect(provider.embedCalls).toHaveLength(1);

    await setAi(owner, true).expect(200);
    await processDirtyTasks(5);
    expect(await RagChunk.countDocuments({ workspaceId })).toBe(1);
  });

  it("does not rebuild the search data when it was already on", async () => {
    await setAi(owner, true).expect(200);
    await makeTask();
    provider.queueEmbed(vector);
    await processDirtyTasks(5);
    await setAi(owner, true).expect(200);
    expect(await Task.countDocuments({ workspaceId, embeddingStatus: "dirty" })).toBe(0);
  });

  it.each([
    ["turned off", [false], 0, "dirty"],
    ["turned off and on again", [false, true], 1, "dirty"],
  ] as const)(
    "leaves no wrong search data when %s during a call",
    async (_name, steps, chunks, status) => {
      await setAi(owner, true).expect(200);
      const task = await makeTask();
      provider.queueEmbed(vector);
      const embed = provider.embed.bind(provider);
      provider.embed = async (req) => {
        const result = await embed(req);
        for (const enabled of steps) await setAi(owner, enabled).expect(200);
        return result;
      };

      await processDirtyTasks(1);
      expect(await RagChunk.countDocuments({ workspaceId })).toBe(chunks);
      expect((await Task.findById(task._id))?.embeddingStatus).toBe(status);
    },
  );
});

describe("the personal agreement", () => {
  it("is shown on the account, and can be taken back", async () => {
    const me = async () =>
      (await as(owner, request(app).get("/auth/me"))).body.user.aiConsentVersion;
    expect(await me()).toBeNull();
    const res = await agree(owner).expect(200);
    expect(res.body.user).toMatchObject({ id: owner.id, aiConsentVersion: AI_CONSENT_VERSION });
    expect(await me()).toBe(AI_CONSENT_VERSION);
    await agree(owner, { accepted: false, version: AI_CONSENT_VERSION }).expect(200);
    expect(await me()).toBeNull();
  });

  it("refuses an agreement to another version of the notice", async () => {
    await agree(owner, { accepted: true, version: AI_CONSENT_VERSION + 1 }).expect(409);
    await request(app).put("/auth/me/ai-consent").send({ accepted: true, version: 1 }).expect(401);
  });
});

describe("names in Insight", () => {
  it("are not sent, and come back in the answer", async () => {
    await setAi(owner, true).expect(200);
    await agree(member).expect(200);
    const task = await makeTask({ assigneeId: owner.id });
    const taskId = String(task._id);
    vi.spyOn(MongoVectorRepo.prototype, "search").mockResolvedValue([
      { taskId, score: 1, text: "Title: Write the plan" },
    ]);
    provider.queueEmbed(vector).queueGenerate(answer(`Member 1 does it [task:${taskId}]`));

    const res = await as(member, request(app).post("/ai/ask"))
      .send({ question: "Is asha rai or Ben writing the plan?", workspaceId })
      .expect(200);

    expect(res.text).toBe(`Asha Rai does it [task:${taskId}]`);
    const sent = JSON.stringify([provider.embedCalls, provider.generateCalls]);
    expect(sent).toContain('assignee=\\"Member 1\\"');
    expect(sent).toContain("Is Member 1 or Member 2 writing the plan?");
    expect(sent).not.toMatch(/asha|ben lee|@test\.local/i);
  });

  it("does not mark a task as unassigned when its assignee is no longer a member", async () => {
    await setAi(owner, true);
    await agree(owner);
    const task = await makeTask({ assigneeId: new mongoose.Types.ObjectId() });
    vi.spyOn(MongoVectorRepo.prototype, "search").mockResolvedValue([
      { taskId: String(task._id), score: 1, text: "x" },
    ]);
    provider.queueEmbed(vector).queueGenerate(answer("ok"));
    await as(owner, request(app).post("/ai/ask")).send({ question: "Who?", workspaceId });
    expect(provider.generateCalls[0]!.prompt).toContain('assignee="someone else"');
  });
});
