import mongoose from "mongoose";
import { describe, expect, it } from "vitest";
import { env } from "../src/config/env";
import { taskToChunkText } from "../src/modules/embeddings/chunkText";
import { RagChunk } from "../src/models/RagChunk";
import { FakeVectorRepo } from "./helpers/fakeVectorRepo";

describe("RagChunk", () => {
  it("rejects embeddings with the wrong dimension", async () => {
    const chunk = new RagChunk({
      workspaceId: new mongoose.Types.ObjectId(),
      sourceType: "task",
      sourceId: new mongoose.Types.ObjectId(),
      text: "Title: Example",
      embedding: [0, 1],
      version: 0,
    });

    await expect(chunk.validate()).rejects.toThrow(
      `Embedding must contain ${env.EMBED_DIMENSIONS} dimensions`,
    );
  });
});

describe("taskToChunkText", () => {
  it("formats task fields and truncates output to 6000 characters", () => {
    const text = taskToChunkText({
      title: "Ship release",
      description: "Prepare the release",
      subtasks: [
        { title: "Run tests", done: false },
        { title: "Deploy", done: true },
      ],
      labels: ["release", "urgent"],
    });

    expect(text).toBe(
      "Title: Ship release\n" +
        "Description: Prepare the release\n" +
        "Subtasks: Run tests; Deploy\n" +
        "Labels: release, urgent",
    );

    const truncated = taskToChunkText({
      title: "Long task",
      description: "x".repeat(7000),
      subtasks: [],
      labels: [],
    });
    expect(truncated).toHaveLength(6000);
  });
});

describe("FakeVectorRepo", () => {
  it("returns results only from the requested workspace", async () => {
    const repo = new FakeVectorRepo([
      { workspaceId: "workspace-a", taskId: "task-a", text: "A", embedding: [1, 0] },
      { workspaceId: "workspace-b", taskId: "task-b", text: "B", embedding: [1, 0] },
    ]);

    await expect(repo.search("workspace-a", [1, 0], 5)).resolves.toEqual([
      { taskId: "task-a", score: 1, text: "A" },
    ]);
  });
});
