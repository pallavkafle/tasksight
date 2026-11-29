import type { VectorRepo, VectorSearchResult } from "../../src/modules/embeddings/vectorRepo";

interface FakeVectorChunk {
  workspaceId: string;
  taskId: string;
  text: string;
  embedding: number[];
}

function cosineSimilarity(left: number[], right: number[]): number {
  if (left.length !== right.length) {
    throw new Error("Cannot compare embeddings with different dimensions");
  }

  let dotProduct = 0;
  let leftMagnitude = 0;
  let rightMagnitude = 0;

  for (let index = 0; index < left.length; index += 1) {
    const leftValue = left[index];
    const rightValue = right[index];
    if (leftValue === undefined || rightValue === undefined) {
      throw new Error("Embedding dimension is missing");
    }

    dotProduct += leftValue * rightValue;
    leftMagnitude += leftValue * leftValue;
    rightMagnitude += rightValue * rightValue;
  }

  const denominator = Math.sqrt(leftMagnitude) * Math.sqrt(rightMagnitude);
  return denominator === 0 ? 0 : dotProduct / denominator;
}

export class FakeVectorRepo implements VectorRepo {
  constructor(private readonly chunks: readonly FakeVectorChunk[]) {}

  async search(
    workspaceId: string,
    queryVector: number[],
    limit: number,
  ): Promise<VectorSearchResult[]> {
    return this.chunks
      .filter((chunk) => chunk.workspaceId === workspaceId)
      .map((chunk) => ({
        taskId: chunk.taskId,
        score: cosineSimilarity(chunk.embedding, queryVector),
        text: chunk.text,
      }))
      .sort((left, right) => right.score - left.score)
      .slice(0, limit);
  }
}
