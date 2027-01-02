import mongoose from "mongoose";
import { env } from "../../config/env";
import { LlmError, getLlm } from "../../llm";
import { logger } from "../../logger";
import { RagChunk } from "../../models/RagChunk";
import { Task, type TaskDoc } from "../../models/Task";
import { Workspace } from "../../models/Workspace";
import { isAiEnabled } from "../ai/consent";
import { taskToChunkText } from "./chunkText";

const BATCH_SIZE = 5;
const ERROR_RETRY_MS = 60_000;
const MIN_RATE_LIMIT_PAUSE_MS = 30_000;
const skippedUntil = new Map<string, number>();
// People who have used today's embeddings, and when they can embed again.
const peopleWaiting = new Map<string, number>();

let pausedUntil = 0;
let workerTimer: ReturnType<typeof setInterval> | null = null;

function normalizeVector(vector: number[]): number[] {
  if (vector.length !== env.EMBED_DIMENSIONS) {
    throw new LlmError("invalid_output", "Embedding has an unexpected dimension");
  }

  let magnitudeSquared = 0;
  for (const value of vector) magnitudeSquared += value * value;
  const magnitude = Math.sqrt(magnitudeSquared);

  if (magnitude === 0 || !Number.isFinite(magnitude)) {
    throw new LlmError("invalid_output", "Embedding cannot be normalized");
  }

  return vector.map((value) => value / magnitude);
}

async function releaseLease(taskId: TaskDoc["_id"], leaseUntil: Date): Promise<void> {
  await Task.updateOne(
    { _id: taskId, embeddingLeaseUntil: leaseUntil },
    { $set: { embeddingLeaseUntil: null } },
  );
}

async function claimTask(
  task: TaskDoc,
  now: Date,
): Promise<{ task: TaskDoc; leaseUntil: Date } | null> {
  if (task.embeddingLeaseUntil && task.embeddingLeaseUntil.getTime() > now.getTime()) {
    return null;
  }

  const leaseUntil = new Date(Date.now() + env.EMBED_LEASE_SECONDS * 1000);
  const claimed = await Task.findOneAndUpdate(
    {
      _id: task._id,
      version: task.version,
      embeddingStatus: "dirty",
      embeddingLeaseUntil: task.embeddingLeaseUntil ?? null,
    },
    { $set: { embeddingLeaseUntil: leaseUntil } },
    { returnDocument: "after" },
  );

  return claimed ? { task: claimed, leaseUntil } : null;
}

async function embedClaimedTask(task: TaskDoc, leaseUntil: Date): Promise<void> {
  const workspaceId = String(task.workspaceId);
  // AI may have been turned off since the list of tasks was read.
  if (!(await isAiEnabled(workspaceId))) {
    await releaseLease(task._id, leaseUntil);
    return;
  }

  const version = task.version;
  const text = taskToChunkText({
    title: task.title,
    description: task.description,
    subtasks: task.subtasks.map((subtask) => ({
      title: subtask.title,
      done: subtask.done,
    })),
    labels: task.labels,
  });
  const result = await getLlm().embed(
    { userId: String(task.createdBy), workspaceId },
    { text, taskType: "RETRIEVAL_DOCUMENT" },
  );
  const embedding = normalizeVector(result.vector);

  await RagChunk.updateOne(
    { sourceType: "task", sourceId: task._id },
    {
      $set: {
        workspaceId: task.workspaceId,
        sourceType: "task",
        sourceId: task._id,
        text,
        embedding,
        version,
      },
    },
    { upsert: true, runValidators: true },
  );

  // Turning AI off saves the switch first and then deletes the search data. If this result was
  // stored after that deletion, the switch is already off here.
  if (!(await isAiEnabled(workspaceId))) {
    await RagChunk.deleteOne({ sourceType: "task", sourceId: task._id });
    await releaseLease(task._id, leaseUntil);
    return;
  }

  const update = await Task.updateOne(
    {
      _id: task._id,
      version,
      embeddingStatus: "dirty",
      embeddingLeaseUntil: leaseUntil,
    },
    { $set: { embeddingStatus: "clean", embeddingLeaseUntil: null } },
  );

  if (update.modifiedCount === 0) {
    const sameVersionTask = await Task.exists({ _id: task._id, version });
    if (!sameVersionTask) {
      await RagChunk.deleteOne({ sourceType: "task", sourceId: task._id, version });
    }
    await releaseLease(task._id, leaseUntil);
  }
}

export async function processDirtyTasks(batchSize: number): Promise<void> {
  try {
    if (!Number.isInteger(batchSize) || batchSize < 1) {
      logger.error({ batchSize }, "Invalid embedding batch size");
      return;
    }
    if (Date.now() < pausedUntil) return;

    const now = new Date(Date.now());
    for (const [userId, retryAt] of peopleWaiting) {
      if (retryAt <= now.getTime()) peopleWaiting.delete(userId);
    }
    const withAi = await Workspace.find({ aiEnabled: true }).select("_id");
    if (withAi.length === 0) return;
    const candidates = await Task.find({
      workspaceId: mongoose.trusted({ $in: withAi.map(({ _id }) => _id) }),
      embeddingStatus: "dirty",
      createdBy: mongoose.trusted({ $nin: [...peopleWaiting.keys()] }),
      $or: [
        { embeddingLeaseUntil: null },
        { embeddingLeaseUntil: mongoose.trusted({ $lte: now }) },
      ],
    }).sort({ updatedAt: 1 });

    let claimedCount = 0;
    for (const candidate of candidates) {
      if (claimedCount >= batchSize) break;

      const taskId = String(candidate._id);
      const retryAt = skippedUntil.get(taskId);
      if (retryAt !== undefined && retryAt > Date.now()) continue;
      if (retryAt !== undefined) skippedUntil.delete(taskId);

      if (peopleWaiting.has(String(candidate.createdBy))) continue;

      const claim = await claimTask(candidate, now);
      if (!claim) continue;
      claimedCount += 1;

      try {
        await embedClaimedTask(claim.task, claim.leaseUntil);
        skippedUntil.delete(taskId);
      } catch (error) {
        await releaseLease(claim.task._id, claim.leaseUntil);

        if (error instanceof LlmError && error.reason === "user_quota") {
          peopleWaiting.set(String(claim.task.createdBy), Date.now() + (error.retryAfterMs ?? 0));
          continue;
        }

        if (
          error instanceof LlmError &&
          (error.reason === "rate_limited" || error.reason === "quota")
        ) {
          pausedUntil = Date.now() + Math.max(error.retryAfterMs ?? 0, MIN_RATE_LIMIT_PAUSE_MS);
          logger.info(
            { reason: error.reason, retryAfterMs: error.retryAfterMs },
            "Embedding worker paused",
          );
          return;
        }

        skippedUntil.set(taskId, Date.now() + ERROR_RETRY_MS);
        logger.error(
          {
            taskId,
            reason: error instanceof LlmError ? error.reason : "provider",
          },
          "Skipping task after embedding error",
        );
      }
    }
  } catch (error) {
    logger.error({ err: error }, "Embedding worker tick failed");
  }
}

export function startEmbeddingWorker(): void {
  if (env.EMBED_WORKER_ENABLED !== "true" || workerTimer !== null) return;

  workerTimer = setInterval(() => {
    void processDirtyTasks(BATCH_SIZE);
  }, env.EMBED_WORKER_INTERVAL_MS);
}
