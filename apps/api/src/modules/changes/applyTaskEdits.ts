import mongoose, { isObjectIdOrHexString, type ClientSession } from "mongoose";
import {
  RESTORE_DAYS,
  TASK_CHANGE_FIELDS,
  type CreateTaskInput,
  type TaskChangeField,
  type TaskChangeSource,
  type TaskFieldChange,
  type UpdateTaskInput,
} from "@tasksight/shared";
import { AppError } from "../../errors/AppError";
import { DeletedTask } from "../../models/DeletedTask";
import { RagChunk } from "../../models/RagChunk";
import { Task, type TaskDoc } from "../../models/Task";
import { TaskChange } from "../../models/TaskChange";
import { Workspace } from "../../models/Workspace";
import { WorkspaceMember } from "../../models/WorkspaceMember";

export type TaskValues = Omit<UpdateTaskInput, "baseVersion">;

export type TaskEdit =
  | { action: "create"; values: CreateTaskInput }
  | {
      action: "update";
      taskId: string;
      values: TaskValues;
      /** Refuse the edit if anything on the task has changed since this version. */
      expectedVersion?: number;
      /** Refuse the edit only if one of its own fields has changed since this version. */
      baseVersion?: number;
      /** The change that this edit takes back. */
      undoOf?: string;
    }
  | { action: "delete"; taskId: string }
  | { action: "restore"; taskId: string };

export interface EditOrigin {
  actorId: string;
  source: TaskChangeSource;
  proposalId?: string;
}

interface AppliedEdit {
  action: "created" | "updated" | "deleted" | "restored";
  task: TaskDoc;
  fields: TaskFieldChange[];
  undoOf?: string;
}

// The text that Insight searches is built from these (see chunkText.ts).
const SEARCHED_FIELDS: readonly TaskChangeField[] = ["title", "description", "subtasks", "labels"];

function readField(task: TaskDoc, field: TaskChangeField): TaskFieldChange["before"] {
  switch (field) {
    case "dueDate":
      return task.dueDate?.toISOString() ?? null;
    case "assigneeId":
      return task.assigneeId ? String(task.assigneeId) : null;
    case "labels":
      return [...task.labels];
    case "subtasks":
      return task.subtasks.map(({ title, done }) => ({ title, done }));
    default:
      return task[field];
  }
}

const readFields = (task: TaskDoc) => TASK_CHANGE_FIELDS.map((field) => readField(task, field));

/** Sets the new values on the task and returns the fields that really changed. */
function setValues(task: TaskDoc, values: TaskValues): TaskFieldChange[] {
  const before = readFields(task);
  task.set(values);
  const after = readFields(task);
  const fields = TASK_CHANGE_FIELDS.map((field, i) => ({
    field,
    before: before[i]!,
    after: after[i]!,
  })).filter((change) => JSON.stringify(change.before) !== JSON.stringify(change.after));
  if (fields.length === 0) return fields;

  const changed = new Set(fields.map(({ field }) => field));
  task.version += 1;
  if (changed.has("status")) task.completedAt = task.status === "done" ? new Date() : null;
  if (SEARCHED_FIELDS.some((field) => changed.has(field))) task.embeddingStatus = "dirty";
  return fields;
}

async function assertCanEdit(workspaceId: string, userId: string, session: ClientSession) {
  const member = await WorkspaceMember.findOne({ workspaceId, userId }).session(session);
  if (!member) throw new AppError("FORBIDDEN", "Not a member of this workspace");
  if (member.role === "viewer") throw new AppError("FORBIDDEN", "Insufficient role");
}

async function assertAssigneesAreMembers(
  workspaceId: string,
  edits: TaskEdit[],
  session: ClientSession,
) {
  const ids = new Set(
    edits.flatMap((edit) =>
      "values" in edit && edit.values.assigneeId ? [edit.values.assigneeId] : [],
    ),
  );
  for (const userId of ids) {
    const isMember =
      isObjectIdOrHexString(userId) &&
      (await WorkspaceMember.exists({ workspaceId, userId }).session(session));
    if (!isMember) {
      const message = "Assignee must be a member of this workspace";
      throw new AppError("VALIDATION_ERROR", message, [{ path: "assigneeId", message }]);
    }
  }
}

async function loadTasks(
  workspaceId: string,
  edits: TaskEdit[],
  session: ClientSession,
): Promise<Map<string, TaskDoc>> {
  const targets = edits.filter((edit) => edit.action === "update" || edit.action === "delete");
  const ids = targets.map(({ taskId }) => taskId);
  if (!ids.every((id) => isObjectIdOrHexString(id))) {
    throw new AppError("NOT_FOUND", "Task not found");
  }
  const found = await Task.find({ _id: mongoose.trusted({ $in: ids }), workspaceId }).session(
    session,
  );
  const tasks = new Map(found.map((task) => [task.id as string, task]));

  const stale = targets.filter(
    (edit) =>
      edit.action === "update" &&
      edit.expectedVersion !== undefined &&
      tasks.get(edit.taskId)?.version !== edit.expectedVersion,
  );
  if (stale.length > 0) {
    throw new AppError(
      "CONFLICT",
      "The task has changed since it was read",
      stale.map(({ taskId }) => ({
        path: taskId,
        message: `Task ${taskId} changed or no longer exists`,
      })),
    );
  }
  if (!ids.every((id) => tasks.has(id))) throw new AppError("NOT_FOUND", "Task not found");
  return tasks;
}

async function loadDeletedTask(
  workspaceId: string,
  taskId: string,
  session: ClientSession,
): Promise<AppliedEdit> {
  const deleted = isObjectIdOrHexString(taskId)
    ? await DeletedTask.findOne({ _id: taskId, workspaceId }).session(session)
    : null;
  if (!deleted) throw new AppError("NOT_FOUND", "Task not found");

  const task = new Task(deleted.task);
  // The deletion used the next version, so the restored task takes the one after it.
  task.version += 2;
  task.embeddingStatus = "dirty";
  task.embeddingLeaseUntil = null;
  const fields: TaskFieldChange[] = [];
  const { assigneeId } = task;
  if (
    assigneeId &&
    !(await WorkspaceMember.exists({ workspaceId, userId: assigneeId }).session(session))
  ) {
    task.assigneeId = null;
    fields.push({ field: "assigneeId", before: String(assigneeId), after: null });
  }
  return { action: "restored", task, fields };
}

/** `fields` are the edited fields whose new value differs from the one stored at `version`. */
async function assertNoConflict(
  taskId: string,
  { baseVersion, version }: { baseVersion: number; version: number },
  fields: TaskFieldChange[],
  session: ClientSession,
) {
  if (baseVersion > version) {
    const message = "This version of the task does not exist";
    throw new AppError("VALIDATION_ERROR", message, [{ path: "baseVersion", message }]);
  }
  if (baseVersion === version || fields.length === 0) return;

  const since = await TaskChange.find({ taskId, version: mongoose.trusted({ $gt: baseVersion }) })
    .select("fields.field")
    .session(session)
    .lean();
  const changedSince = new Set(since.flatMap((change) => change.fields.map(({ field }) => field)));
  // Old records expire. Without all of them nobody knows what changed, so every field counts.
  const complete = since.length === version - baseVersion;
  const conflicts = fields.filter(({ field }) => !complete || changedSince.has(field));
  if (conflicts.length > 0) {
    throw new AppError(
      "CONFLICT",
      "This task was changed in the meantime",
      conflicts.map(({ field }) => ({ path: field, message: "Changed in the meantime" })),
    );
  }
}

async function moveToDeleted(
  workspaceId: string,
  deletedBy: string,
  tasks: TaskDoc[],
  session: ClientSession,
) {
  const deletedAt = new Date();
  const purgeAt = new Date(deletedAt.getTime() + RESTORE_DAYS * 24 * 60 * 60 * 1000);
  const inDeleted = mongoose.trusted({ $in: tasks.map(({ _id }) => _id) });
  await DeletedTask.insertMany(
    tasks.map((task) => ({
      _id: task._id,
      workspaceId,
      title: task.title,
      deletedBy,
      deletedAt,
      task: task.toObject(),
    })),
    { session },
  );
  await Task.deleteMany({ _id: inDeleted, workspaceId }, { session });
  await RagChunk.deleteMany({ sourceType: "task", sourceId: inDeleted }, { session });
  await TaskChange.updateMany(
    { taskId: inDeleted, workspaceId },
    { $set: { purgeAt } },
    { session },
  );
}

async function recordChanges(
  workspaceId: string,
  origin: EditOrigin,
  applied: AppliedEdit[],
  session: ClientSession,
) {
  const workspace = await Workspace.findOneAndUpdate(
    { _id: workspaceId },
    { $inc: { changeSeq: applied.length } },
    { session, returnDocument: "after", timestamps: false },
  ).orFail();
  const firstSeq = workspace.changeSeq - applied.length + 1;
  await TaskChange.insertMany(
    applied.map(({ action, task, fields, undoOf }, i) => ({
      workspaceId,
      taskId: task._id,
      seq: firstSeq + i,
      version: action === "deleted" ? task.version + 1 : task.version,
      action,
      source: origin.source,
      actorId: origin.actorId,
      proposalId: origin.proposalId ?? null,
      taskTitle: task.title,
      fields,
      undoOf: undoOf ?? null,
    })),
    { session },
  );
}

/**
 * The only way to change what people see of a task, whoever asks for it. It checks the role,
 * checks for conflicts, saves the tasks and records what changed. Either all edits are saved or none.
 *
 * Call it inside withWorkspaceLock: the lock makes changes in one workspace wait for each other, so
 * nothing read here can change before it is saved. Every check comes before the first write, so a
 * caller can catch an AppError and still save something else in the same transaction.
 *
 * Use at most one edit per task. Returns the tasks in the order of the edits.
 */
export async function applyTaskEdits(
  workspaceId: string,
  origin: EditOrigin,
  edits: TaskEdit[],
  session: ClientSession,
): Promise<TaskDoc[]> {
  if (edits.length === 0) return [];
  // Someone who leaves does not need the right to edit: their tasks are unassigned for them.
  if (origin.source !== "membership") await assertCanEdit(workspaceId, origin.actorId, session);
  await assertAssigneesAreMembers(workspaceId, edits, session);
  const tasks = await loadTasks(workspaceId, edits, session);

  const restored = new Map<string, AppliedEdit>();
  for (const edit of edits) {
    if (edit.action !== "restore") continue;
    restored.set(edit.taskId, await loadDeletedTask(workspaceId, edit.taskId, session));
  }

  const results = edits.map((edit): AppliedEdit => {
    if (edit.action === "restore") return restored.get(edit.taskId)!;
    if (edit.action === "create") {
      const task = new Task({ ...edit.values, workspaceId, createdBy: origin.actorId });
      if (task.status === "done") task.completedAt = new Date();
      return { action: "created", task, fields: [] };
    }
    const task = tasks.get(edit.taskId)!;
    if (edit.action === "delete") return { action: "deleted", task, fields: [] };
    return {
      action: "updated",
      task,
      fields: setValues(task, edit.values),
      undoOf: edit.undoOf,
    };
  });
  for (const [i, edit] of edits.entries()) {
    if (edit.action !== "update" || edit.baseVersion === undefined) continue;
    const { task, fields } = results[i]!;
    const version = fields.length > 0 ? task.version - 1 : task.version;
    await assertNoConflict(
      edit.taskId,
      { baseVersion: edit.baseVersion, version },
      fields,
      session,
    );
  }
  const applied = results.filter(({ action, fields }) => action !== "updated" || fields.length > 0);
  if (applied.length === 0) return results.map(({ task }) => task);

  const saved = applied.filter(({ action }) => action !== "deleted").map(({ task }) => task);
  if (saved.length > 0) await Task.bulkSave(saved, { session });

  const deleted = applied.filter(({ action }) => action === "deleted").map(({ task }) => task);
  if (deleted.length > 0) await moveToDeleted(workspaceId, origin.actorId, deleted, session);

  const restoredIds = [...restored.values()].map(({ task }) => task._id);
  if (restoredIds.length > 0) {
    const inRestored = mongoose.trusted({ $in: restoredIds });
    await DeletedTask.deleteMany({ _id: inRestored, workspaceId }, { session });
    await TaskChange.updateMany(
      { taskId: inRestored, workspaceId },
      { $set: { purgeAt: null } },
      { session },
    );
  }

  await recordChanges(workspaceId, origin, applied, session);
  return results.map(({ task }) => task);
}
