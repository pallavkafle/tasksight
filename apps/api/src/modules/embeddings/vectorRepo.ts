export interface VectorSearchResult {
  taskId: string;
  score: number;
  text: string;
}

export interface VectorRepo {
  search(workspaceId: string, queryVector: number[], limit: number): Promise<VectorSearchResult[]>;
}
