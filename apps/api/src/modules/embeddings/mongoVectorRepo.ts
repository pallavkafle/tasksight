import mongoose from "mongoose";
import { env } from "../../config/env";
import { RagChunk } from "../../models/RagChunk";
import type { VectorRepo, VectorSearchResult } from "./vectorRepo";

export class MongoVectorRepo implements VectorRepo {
  async search(
    workspaceId: string,
    queryVector: number[],
    limit: number,
  ): Promise<VectorSearchResult[]> {
    if (!mongoose.isObjectIdOrHexString(workspaceId)) {
      throw new TypeError("workspaceId must be a valid ObjectId");
    }

    return RagChunk.aggregate<VectorSearchResult>([
      {
        $vectorSearch: {
          index: env.VECTOR_INDEX_NAME,
          path: "embedding",
          queryVector,
          numCandidates: Math.max(50, limit * 10),
          limit,
          filter: {
            workspaceId: new mongoose.Types.ObjectId(workspaceId),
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
    ]).exec();
  }
}
