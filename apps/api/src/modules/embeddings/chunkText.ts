import type { Task as TaskResponse } from "@tasksight/shared";

const MAX_CHUNK_CHARACTERS = 6000;

export function taskToChunkText(
  task: Pick<TaskResponse, "title" | "description" | "subtasks" | "labels">,
): string {
  const text = [
    `Title: ${task.title}`,
    `Description: ${task.description}`,
    `Subtasks: ${task.subtasks.map((subtask) => subtask.title).join("; ")}`,
    `Labels: ${task.labels.join(", ")}`,
  ].join("\n");

  return text.slice(0, MAX_CHUNK_CHARACTERS);
}
