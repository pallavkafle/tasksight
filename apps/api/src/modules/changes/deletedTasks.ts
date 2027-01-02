import mongoose from "mongoose";
import type { DeletedTaskList, Task as TaskResponse } from "@tasksight/shared";
import { withWorkspaceLock } from "../../db/workspaceLock";
import { DeletedTask } from "../../models/DeletedTask";
import { User } from "../../models/User";
import { toTaskResponse } from "../tasks/service";
import { applyTaskEdits } from "./applyTaskEdits";

// shortcut: older deletions are not listed, add pages when a team deletes more than this in 30 days
const LIST_LIMIT = 50;

export async function listDeletedTasks(workspaceId: string): Promise<DeletedTaskList> {
  const deleted = await DeletedTask.find({ workspaceId })
    .select("title deletedBy deletedAt")
    .sort({ deletedAt: -1 })
    .limit(LIST_LIMIT);
  const people = await User.find({
    _id: mongoose.trusted({ $in: deleted.map(({ deletedBy }) => deletedBy) }),
  }).select("name");
  const names = new Map(people.map((person) => [person.id as string, person.name]));
  return {
    items: deleted.map((task) => ({
      id: String(task._id),
      title: task.title,
      deletedBy: names.get(String(task.deletedBy)) ?? null,
      deletedAt: task.deletedAt.toISOString(),
    })),
  };
}

export async function restoreTask(
  workspaceId: string,
  userId: string,
  taskId: string,
): Promise<TaskResponse> {
  const [task] = await withWorkspaceLock(workspaceId, (session) =>
    applyTaskEdits(
      workspaceId,
      { actorId: userId, source: "person" },
      [{ action: "restore", taskId }],
      session,
    ),
  );
  return toTaskResponse(task!);
}
