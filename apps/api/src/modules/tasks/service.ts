import mongoose, { isObjectIdOrHexString, type PipelineStage } from "mongoose";
import type {
  CreateTaskInput,
  TaskListQuery,
  Task as TaskResponse,
  UpdateTaskInput,
} from "@tasksight/shared";
import { withWorkspaceLock } from "../../db/workspaceLock";
import { AppError } from "../../errors/AppError";
import { Task, type TaskDoc } from "../../models/Task";
import { applyTaskEdits, type TaskEdit } from "../changes/applyTaskEdits";

const SENTINEL_MAX = new Date(8640000000000000);
const SENTINEL_MIN = new Date(-8640000000000000);

interface CursorPayload {
  v: string;
  i: string;
}

interface TaskRaw {
  _id: unknown;
  workspaceId: unknown;
  title: string;
  description?: string | null;
  status: "todo" | "in_progress" | "done";
  priority: "low" | "medium" | "high";
  dueDate?: Date | string | null;
  labels?: unknown[];
  assigneeId?: unknown;
  subtasks?: Array<{ title: string; done: boolean }>;
  createdBy: unknown;
  version: number;
  embeddingStatus: "clean" | "dirty";
  completedAt?: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

function encodeCursor(v: Date, i: string): string {
  const payload: CursorPayload = { v: v.toISOString(), i };
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

function decodeCursor(s: string): { v: Date; i: string } {
  try {
    const payload = JSON.parse(Buffer.from(s, "base64url").toString()) as CursorPayload;
    const v = new Date(payload.v);
    if (Number.isNaN(v.getTime()) || !isObjectIdOrHexString(payload.i)) {
      throw new Error("bad cursor");
    }
    return { v, i: payload.i };
  } catch {
    throw new AppError("VALIDATION_ERROR", "Invalid cursor");
  }
}

function rawToResponse(t: TaskRaw): TaskResponse {
  return {
    id: String(t._id),
    workspaceId: String(t.workspaceId),
    title: t.title,
    description: t.description ?? "",
    status: t.status,
    priority: t.priority,
    dueDate: t.dueDate ? new Date(t.dueDate).toISOString() : null,
    labels: Array.isArray(t.labels) ? t.labels.map(String) : [],
    assigneeId: t.assigneeId ? String(t.assigneeId) : null,
    subtasks: Array.isArray(t.subtasks)
      ? t.subtasks.map((s) => ({ title: s.title, done: s.done }))
      : [],
    createdBy: String(t.createdBy),
    version: t.version,
    embeddingStatus: t.embeddingStatus,
    completedAt: t.completedAt ? new Date(t.completedAt).toISOString() : null,
    createdAt: new Date(t.createdAt).toISOString(),
    updatedAt: new Date(t.updatedAt).toISOString(),
  };
}

export function toTaskResponse(task: TaskDoc): TaskResponse {
  return rawToResponse(task.toObject() as unknown as TaskRaw);
}

async function applyOne(
  workspaceId: string,
  userId: string,
  edit: TaskEdit,
): Promise<TaskResponse> {
  const [task] = await withWorkspaceLock(workspaceId, (session) =>
    applyTaskEdits(workspaceId, { actorId: userId, source: "person" }, [edit], session),
  );
  return toTaskResponse(task!);
}

export async function create(
  workspaceId: string,
  userId: string,
  input: CreateTaskInput,
): Promise<TaskResponse> {
  return applyOne(workspaceId, userId, { action: "create", values: input });
}

export async function getById(workspaceId: string, taskId: string): Promise<TaskResponse> {
  if (!isObjectIdOrHexString(taskId)) throw new AppError("NOT_FOUND", "Task not found");
  const doc = await Task.findOne({ _id: taskId, workspaceId });
  if (!doc) throw new AppError("NOT_FOUND", "Task not found");
  return toTaskResponse(doc);
}

export async function update(
  workspaceId: string,
  taskId: string,
  userId: string,
  { baseVersion, ...values }: UpdateTaskInput,
): Promise<TaskResponse> {
  return applyOne(workspaceId, userId, { action: "update", taskId, values, baseVersion });
}

export async function remove(workspaceId: string, taskId: string, userId: string): Promise<void> {
  await applyOne(workspaceId, userId, { action: "delete", taskId });
}

export interface ListResult {
  items: TaskResponse[];
  nextCursor: string | null;
}

export async function list(workspaceId: string, q: TaskListQuery): Promise<ListResult> {
  if (!isObjectIdOrHexString(workspaceId)) throw new AppError("NOT_FOUND", "Workspace not found");

  const [sortField, sortDirStr] = (q.sort as string).split(":") as [string, string];
  const dir = sortDirStr === "asc" ? 1 : -1;

  const match: Record<string, unknown> = {
    workspaceId: new mongoose.Types.ObjectId(workspaceId),
  };
  if (q.status) match.status = q.status;
  if (q.priority) match.priority = q.priority;
  if (q.assigneeId) {
    if (!isObjectIdOrHexString(q.assigneeId)) {
      throw new AppError("VALIDATION_ERROR", "Invalid assigneeId filter");
    }
    match.assigneeId = new mongoose.Types.ObjectId(q.assigneeId);
  }
  if (q.label) match.labels = q.label;
  if (q.dueFrom || q.dueTo) {
    const dueFilter: Record<string, Date> = {};
    if (q.dueFrom) dueFilter.$gte = q.dueFrom;
    if (q.dueTo) dueFilter.$lte = q.dueTo;
    match.dueDate = dueFilter;
  }

  const sortValExpr =
    sortField === "createdAt"
      ? "$createdAt"
      : { $ifNull: ["$dueDate", dir === 1 ? SENTINEL_MAX : SENTINEL_MIN] };

  const pipeline: Record<string, unknown>[] = [
    { $match: match },
    { $addFields: { __sortVal: sortValExpr } },
  ];

  if (q.cursor) {
    const c = decodeCursor(q.cursor);
    const op = dir === 1 ? "$gt" : "$lt";
    pipeline.push({
      $match: {
        $or: [
          { __sortVal: { [op]: c.v } },
          { __sortVal: c.v, _id: { [op]: new mongoose.Types.ObjectId(c.i) } },
        ],
      },
    });
  }

  pipeline.push({ $sort: { __sortVal: dir, _id: dir } });
  pipeline.push({ $limit: q.limit + 1 });

  const docs = (await Task.aggregate(
    pipeline as unknown as PipelineStage[],
  )) as unknown as TaskRaw[];
  const hasMore = docs.length > q.limit;
  const sliced = hasMore ? docs.slice(0, q.limit) : docs;

  let nextCursor: string | null = null;
  if (hasMore && sliced.length > 0) {
    const last = sliced[sliced.length - 1]!;
    const lastSort = (last as unknown as { __sortVal: Date }).__sortVal;
    nextCursor = encodeCursor(lastSort, String(last._id));
  }

  return {
    items: sliced.map(rawToResponse),
    nextCursor,
  };
}
