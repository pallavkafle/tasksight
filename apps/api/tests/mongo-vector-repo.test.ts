import mongoose from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "../src/config/env";
import { RagChunk } from "../src/models/RagChunk";
import { MongoVectorRepo } from "../src/modules/embeddings/mongoVectorRepo";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("MongoVectorRepo", () => {
  it("uses a workspace-scoped task vector search and projects task results", async () => {
    const workspaceId = new mongoose.Types.ObjectId();
    const queryVector = Array.from({ length: env.EMBED_DIMENSIONS }, () => 0.25);
    const results = [{ taskId: "507f1f77bcf86cd799439011", score: 0.9, text: "Task text" }];
    const aggregate = RagChunk.aggregate([]);
    const exec = vi.spyOn(aggregate, "exec").mockResolvedValue(results);
    const aggregateSpy = vi.spyOn(RagChunk, "aggregate").mockReturnValue(aggregate);

    await expect(
      new MongoVectorRepo().search(workspaceId.toHexString(), queryVector, 5),
    ).resolves.toEqual(results);

    expect(exec).toHaveBeenCalledOnce();
    expect(aggregateSpy).toHaveBeenCalledWith([
      {
        $vectorSearch: {
          index: env.VECTOR_INDEX_NAME,
          path: "embedding",
          queryVector,
          numCandidates: 50,
          limit: 5,
          filter: {
            workspaceId,
            sourceType: "task",
          },
        },
      },
      {
        $project: {
          _id: 0,
          taskId: { $toString: "$sourceId" },
          score: { $meta: "vectorSearchScore" },
          text: 1,
        },
      },
    ]);
  });
});
