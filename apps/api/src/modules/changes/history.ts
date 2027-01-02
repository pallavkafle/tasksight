import mongoose, { isObjectIdOrHexString } from "mongoose";
import {
  taskHistoryResponseSchema,
  type TaskHistoryQuery,
  type TaskHistoryResponse,
} from "@tasksight/shared";
import { AppError } from "../../errors/AppError";
import { Task } from "../../models/Task";
import { TaskChange } from "../../models/TaskChange";
import { User } from "../../models/User";

export async function getTaskHistory(
  workspaceId: string,
  taskId: string,
  { before, limit }: TaskHistoryQuery,
): Promise<TaskHistoryResponse> {
  if (!isObjectIdOrHexString(taskId) || !(await Task.exists({ _id: taskId, workspaceId }))) {
    throw new AppError("NOT_FOUND", "Task not found");
  }
  const found = await TaskChange.find({
    workspaceId,
    taskId,
    ...(before !== undefined && { version: mongoose.trusted({ $lt: before }) }),
  })
    .sort({ version: -1 })
    .limit(limit + 1)
    .lean();
  const changes = found.slice(0, limit);

  const people = await User.find({
    _id: mongoose.trusted({ $in: changes.map(({ actorId }) => actorId) }),
  }).select("name");
  const names = new Map(people.map((person) => [person.id as string, person.name]));

  return taskHistoryResponseSchema.parse({
    items: changes.map((change) => ({
      id: String(change._id),
      action: change.action,
      source: change.source,
      actor: { id: String(change.actorId), name: names.get(String(change.actorId)) ?? null },
      version: change.version,
      fields: change.fields,
      undoOf: change.undoOf ? String(change.undoOf) : null,
      createdAt: change.createdAt.toISOString(),
    })),
    nextBefore: found.length > limit ? changes.at(-1)!.version : null,
  });
}
