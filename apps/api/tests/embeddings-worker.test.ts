import mongoose from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "../src/config/env";
import { LlmError, setLlmForTests } from "../src/llm";
import { ResponseCache } from "../src/llm/cache";
import { LlmLimiter } from "../src/llm/limiter";
import { LlmService, type CachedGenerate } from "../src/llm/service";
import type { EmbedResult } from "../src/llm/types";
import { RagChunk } from "../src/models/RagChunk";
import { Task } from "../src/models/Task";
import { Workspace } from "../src/models/Workspace";
import { processDirtyTasks } from "../src/modules/embeddings/worker";
import { FakeProvider } from "./helpers/fakeProvider";

function makeService(provider: FakeProvider): LlmService {
  return new LlmService({
    provider,
    limiter: new LlmLimiter({}),
    cache: new ResponseCache<CachedGenerate>(10, 60_000),
    textModel: "main",
    fallbackModel: "fallback",
    embedModel: "embedding",
    userDailyQuota: 100,
    userDailyEmbeds: 200,
  });
}

function embeddingResult(): EmbedResult {
  return {
    vector: Array.from({ length: env.EMBED_DIMENSIONS }, () => 1),
    model: "embedding",
    tokensIn: 4,
  };
}

async function makeDirtyTask(embeddingLeaseUntil: Date | null = null) {
  const workspace = await Workspace.create({
    name: "Team",
    ownerId: new mongoose.Types.ObjectId(),
    aiEnabled: true,
  });
  return Task.create({
    workspaceId: workspace._id,
    createdBy: new mongoose.Types.ObjectId(),
    title: "Worker task",
    description: "Task details",
    labels: ["work"],
    subtasks: [{ title: "Check result", done: false }],
    embeddingStatus: "dirty",
    embeddingLeaseUntil,
  });
}

afterEach(() => {
  setLlmForTests(null);
  vi.restoreAllMocks();
});

describe("embedding worker", () => {
  it("embeds dirty tasks with RETRIEVAL_DOCUMENT and marks the matching version clean", async () => {
    const task = await makeDirtyTask();
    const provider = new FakeProvider().queueEmbed(embeddingResult());
    setLlmForTests(makeService(provider));

    await processDirtyTasks(5);

    const updated = await Task.findById(task._id);
    expect(updated?.embeddingStatus).toBe("clean");
    expect(updated?.embeddingLeaseUntil).toBeNull();
    expect(provider.embedCalls).toEqual([
      {
        text:
          "Title: Worker task\n" +
          "Description: Task details\n" +
          "Subtasks: Check result\n" +
          "Labels: work",
        taskType: "RETRIEVAL_DOCUMENT",
      },
    ]);

    const chunk = await RagChunk.findOne({ sourceType: "task", sourceId: task._id });
    expect(chunk).not.toBeNull();
    if (!chunk) throw new Error("Expected the task chunk to be stored");
    expect(chunk.version).toBe(task.version);
    expect(chunk.embedding).toHaveLength(env.EMBED_DIMENSIONS);
    expect(Math.sqrt(chunk.embedding.reduce((sum, value) => sum + value * value, 0))).toBeCloseTo(
      1,
    );
  });

  it("leaves the task dirty when its version changes during embedding", async () => {
    const task = await makeDirtyTask();
    const provider = new FakeProvider().queueEmbed(embeddingResult());
    const service = makeService(provider);
    const originalEmbed = service.embed.bind(service);

    let signalStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      signalStarted = resolve;
    });
    let releaseEmbed!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseEmbed = resolve;
    });

    service.embed = async (context, request) => {
      signalStarted();
      await gate;
      return originalEmbed(context, request);
    };
    setLlmForTests(service);

    const processing = processDirtyTasks(1);
    await started;
    await Task.updateOne(
      { _id: task._id },
      { $set: { title: "Updated task", embeddingStatus: "dirty" }, $inc: { version: 1 } },
    );
    releaseEmbed();
    await processing;

    const updated = await Task.findById(task._id);
    expect(updated?.version).toBe(task.version + 1);
    expect(updated?.embeddingStatus).toBe("dirty");
    expect(updated?.embeddingLeaseUntil).toBeNull();
    expect(await RagChunk.countDocuments({ sourceId: task._id })).toBe(0);
  });

  it("claims a dirty task only once under concurrent worker ticks", async () => {
    await makeDirtyTask();
    const provider = new FakeProvider().queueEmbed(embeddingResult(), embeddingResult());
    const service = makeService(provider);
    const originalEmbed = service.embed.bind(service);

    let signalStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      signalStarted = resolve;
    });
    let releaseEmbed!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseEmbed = resolve;
    });
    let calls = 0;

    service.embed = async (context, request) => {
      calls += 1;
      if (calls === 1) {
        signalStarted();
        await gate;
      }
      return originalEmbed(context, request);
    };
    setLlmForTests(service);

    const firstTick = processDirtyTasks(1);
    await started;
    await processDirtyTasks(1);
    expect(calls).toBe(1);

    releaseEmbed();
    await firstTick;
    expect(provider.embedCalls).toHaveLength(1);
  });

  it("preserves the chunk when an expired lease is reclaimed for the same task version", async () => {
    const task = await makeDirtyTask();
    const now = Date.now();
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(now);
    const provider = new FakeProvider().queueEmbed(embeddingResult(), embeddingResult());
    const service = makeService(provider);
    const originalEmbed = service.embed.bind(service);

    let signalStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      signalStarted = resolve;
    });
    let releaseEmbed!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseEmbed = resolve;
    });
    let calls = 0;

    service.embed = async (context, request) => {
      calls += 1;
      if (calls === 1) {
        signalStarted();
        await gate;
      }
      return originalEmbed(context, request);
    };
    setLlmForTests(service);

    const firstTick = processDirtyTasks(1);
    await started;
    nowSpy.mockReturnValue(now + env.EMBED_LEASE_SECONDS * 1000 + 1);
    await processDirtyTasks(1);
    releaseEmbed();
    await firstTick;

    const updated = await Task.findById(task._id);
    expect(updated?.embeddingStatus).toBe("clean");
    expect(await RagChunk.countDocuments({ sourceId: task._id, version: task.version })).toBe(1);
  });

  it("reclaims a task after its five-minute lease expires", async () => {
    const expiredLease = new Date(Date.now() - env.EMBED_LEASE_SECONDS * 1000 - 1);
    const task = await makeDirtyTask(expiredLease);
    const provider = new FakeProvider().queueEmbed(embeddingResult());
    setLlmForTests(makeService(provider));

    await processDirtyTasks(5);

    expect(provider.embedCalls).toHaveLength(1);
    expect((await Task.findById(task._id))?.embeddingStatus).toBe("clean");
  });

  it("skips other embedding errors for 60 seconds", async () => {
    const now = Date.now();
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(now);
    const task = await makeDirtyTask();
    const provider = new FakeProvider().queueEmbed(
      new LlmError("provider", "temporary"),
      embeddingResult(),
    );
    setLlmForTests(makeService(provider));

    await processDirtyTasks(1);
    await processDirtyTasks(1);
    expect(provider.embedCalls).toHaveLength(1);

    nowSpy.mockReturnValue(now + 60_001);
    await processDirtyTasks(1);
    expect(provider.embedCalls).toHaveLength(2);
    expect((await Task.findById(task._id))?.embeddingStatus).toBe("clean");
  });

  it("stops the current tick on rate-limited or quota errors without throwing", async () => {
    const now = Date.now();
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(now);
    await makeDirtyTask();
    await makeDirtyTask();
    const provider = new FakeProvider().queueEmbed(
      new LlmError("rate_limited", "slow down", 5_000),
      new LlmError("quota", "daily limit"),
    );
    setLlmForTests(makeService(provider));

    await expect(processDirtyTasks(5)).resolves.toBeUndefined();
    await processDirtyTasks(5);
    expect(provider.embedCalls).toHaveLength(1);

    nowSpy.mockReturnValue(now + 30_001);
    await expect(processDirtyTasks(5)).resolves.toBeUndefined();
    expect(provider.embedCalls).toHaveLength(2);
  });
});
