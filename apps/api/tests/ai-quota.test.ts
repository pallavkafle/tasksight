import mongoose from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "../src/config/env";
import { LlmError, setLlmForTests } from "../src/llm";
import { ResponseCache } from "../src/llm/cache";
import { LlmLimiter } from "../src/llm/limiter";
import { LlmService, type CachedGenerate, type LlmServiceOptions } from "../src/llm/service";
import { AiLog } from "../src/models/AiLog";
import { Task } from "../src/models/Task";
import { Workspace } from "../src/models/Workspace";
import { answerAsk } from "../src/modules/ai/ask";
import { processDirtyTasks } from "../src/modules/embeddings/worker";
import { FakeProvider } from "./helpers/fakeProvider";
import { FakeVectorRepo } from "./helpers/fakeVectorRepo";

const newUser = () => new mongoose.Types.ObjectId().toString();
const reply = { text: "answer", model: "main", tokensIn: 5, tokensOut: 3 };
const vector = {
  vector: Array.from({ length: env.EMBED_DIMENSIONS }, () => 1),
  model: "embedding",
  tokensIn: 4,
};
const down = new LlmError("provider", "down");

function build(overrides: Partial<LlmServiceOptions> = {}) {
  const provider = new FakeProvider();
  const service = new LlmService({
    provider,
    limiter: new LlmLimiter({}),
    cache: new ResponseCache<CachedGenerate>(0, 0),
    textModel: "main",
    fallbackModel: "main",
    embedModel: "embedding",
    userDailyQuota: 30,
    userDailyEmbeds: 200,
    ...overrides,
  });
  const ask = (userId: string, prompt = "q") =>
    service.generate({ userId, feature: "ask" }, { prompt });
  const embed = (userId: string) =>
    service.embed({ userId }, { text: "x", taskType: "RETRIEVAL_DOCUMENT" });
  return { provider, service, ask, embed };
}

async function makeTask(createdBy: string) {
  const workspace = await Workspace.create({ name: "Team", ownerId: createdBy, aiEnabled: true });
  return Task.create({
    workspaceId: workspace._id,
    createdBy,
    title: "Task",
    embeddingStatus: "dirty",
  });
}

afterEach(() => {
  setLlmForTests(null);
  vi.restoreAllMocks();
});

describe("daily AI limit", () => {
  it("lets exactly 30 of 80 parallel calls through", async () => {
    for (let round = 0; round < 20; round++) {
      const { provider, service, ask } = build();
      const userId = newUser();
      provider.queueGenerate(...Array.from({ length: 80 }, () => reply));

      const results = await Promise.all(Array.from({ length: 80 }, () => ask(userId)));

      expect(provider.generateCalls).toHaveLength(30);
      expect(results.filter((result) => result.fromSample)).toHaveLength(50);
      expect(await service.getUserQuota(userId)).toMatchObject({ limit: 30, usedToday: 30 });
    }
  });

  it("gives calls back when the provider fails", async () => {
    const { provider, service, ask } = build({ userDailyQuota: 2 });
    const userId = newUser();
    provider.queueGenerate(down, down, reply, reply);

    await Promise.all([ask(userId), ask(userId)]);
    expect((await service.getUserQuota(userId)).usedToday).toBe(0);

    expect((await ask(userId)).fromSample).toBe(false);
    expect((await ask(userId)).fromSample).toBe(false);
    expect((await ask(userId)).fromSample).toBe(true);
  });

  it("counts each person on their own", async () => {
    const { provider, ask } = build({ userDailyQuota: 1 });
    provider.queueGenerate(reply, reply);
    expect((await ask(newUser())).fromSample).toBe(false);
    expect((await ask(newUser())).fromSample).toBe(false);
  });

  it("starts again at midnight US Pacific time and says when that is", async () => {
    let now = Date.UTC(2026, 11, 2, 7, 59, 59);
    const { provider, service, ask } = build({ userDailyQuota: 1, now: () => now });
    const userId = newUser();
    provider.queueGenerate(reply, reply);

    await ask(userId);
    expect((await ask(userId)).fromSample).toBe(true);
    expect((await service.getUserQuota(userId)).resetsAt).toBe("2026-12-02T08:00:00.000Z");

    now += 1000;
    expect((await ask(userId)).fromSample).toBe(false);
    expect((await service.getUserQuota(userId)).resetsAt).toBe("2026-12-03T08:00:00.000Z");
  });
});

describe("daily embedding limit", () => {
  it("stops before calling the provider and says how long to wait", async () => {
    const now = Date.UTC(2026, 11, 2, 7, 0);
    const { provider, service, embed } = build({ userDailyEmbeds: 2, now: () => now });
    const userId = newUser();
    provider.queueEmbed(down, vector, vector, vector);

    await expect(embed(userId)).rejects.toMatchObject({ reason: "provider" });
    await embed(userId);
    await embed(userId);
    await expect(embed(userId)).rejects.toMatchObject({
      reason: "user_quota",
      retryAfterMs: 60 * 60 * 1000,
    });

    expect(provider.embedCalls).toHaveLength(3);
    expect(await service.getUserQuota(userId)).toMatchObject({
      usedToday: 0,
      embedLimit: 2,
      embedUsedToday: 2,
    });
    expect(await AiLog.countDocuments({ userId, errorCode: "user_quota" })).toBe(1);
  });

  it("does not let one person's tasks hold up another's", async () => {
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const { provider, service } = build({ userDailyEmbeds: 1, now: () => Date.now() });
    setLlmForTests(service);
    provider.queueEmbed(vector, vector, vector);
    const [busy, quiet] = [newUser(), newUser()];
    await makeTask(busy);
    await makeTask(busy);
    const other = await makeTask(quiet);
    const waiting = () => Task.countDocuments({ createdBy: busy, embeddingStatus: "dirty" });

    await processDirtyTasks(5);
    expect((await Task.findById(other._id))?.embeddingStatus).toBe("clean");
    expect(await waiting()).toBe(1);

    await processDirtyTasks(5);
    expect(await AiLog.countDocuments({ userId: busy, errorCode: "user_quota" })).toBe(1);

    clock.mockReturnValue(start + 25 * 60 * 60 * 1000);
    await processDirtyTasks(5);
    expect(await waiting()).toBe(0);
  });
});

describe("Insight over the daily limit", () => {
  it("answers with the sample without spending an embedding", async () => {
    const { provider, service } = build({ userDailyQuota: 0 });
    setLlmForTests(service);
    const userId = newUser();

    const result = await answerAsk(
      { question: "What is due?", workspaceId: newUser(), tz: "UTC" },
      userId,
      {
        vectorRepo: new FakeVectorRepo([]),
      },
    );

    expect(result.fromSample).toBe(true);
    expect(provider.embedCalls).toHaveLength(0);
    expect(await AiLog.find({ userId })).toMatchObject([
      { feature: "ask", success: false, fromSample: true, errorCode: "user_quota" },
    ]);
  });
});
