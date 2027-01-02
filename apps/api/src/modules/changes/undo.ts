import { isObjectIdOrHexString } from "mongoose";
import { updateTaskSchema, type UndoChangeResponse } from "@tasksight/shared";
import { withWorkspaceLock } from "../../db/workspaceLock";
import { AppError } from "../../errors/AppError";
import { TaskChange } from "../../models/TaskChange";
import { toTaskResponse } from "../tasks/service";
import { applyTaskEdits, type TaskEdit } from "./applyTaskEdits";

/**
 * Puts back the values from before a change, as a new change. It is refused if one of the same
 * fields was changed again later. An approved AI proposal is taken back as a whole, like it was
 * approved.
 */
export async function undoChange(
  workspaceId: string,
  userId: string,
  changeId: string,
): Promise<UndoChangeResponse> {
  if (!isObjectIdOrHexString(changeId)) throw new AppError("NOT_FOUND", "Change not found");

  const tasks = await withWorkspaceLock(workspaceId, async (session) => {
    const change = await TaskChange.findOne({ _id: changeId, workspaceId }).session(session);
    if (!change) throw new AppError("NOT_FOUND", "Change not found");
    if (change.action !== "updated") {
      throw new AppError("VALIDATION_ERROR", "Only edits can be undone");
    }
    const changes = change.proposalId
      ? await TaskChange.find({ workspaceId, proposalId: change.proposalId }).session(session)
      : [change];

    const edits = changes.map(({ id, taskId, version, fields }): TaskEdit => ({
      action: "update",
      taskId: String(taskId),
      values: updateTaskSchema.parse(
        Object.fromEntries(fields.map(({ field, before }) => [field, before])),
      ),
      baseVersion: version,
      undoOf: id as string,
    }));
    try {
      return await applyTaskEdits(
        workspaceId,
        { actorId: userId, source: "person" },
        edits,
        session,
      );
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      if (error.code === "NOT_FOUND") {
        throw new AppError("CONFLICT", "This cannot be undone, because a task was deleted");
      }
      if (error.code !== "CONFLICT") throw error;
      throw new AppError(
        "CONFLICT",
        "This cannot be undone, because the same field was changed again later",
        error.details,
      );
    }
  });
  return { tasks: tasks.map(toTaskResponse) };
}
