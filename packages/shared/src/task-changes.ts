import { z } from "zod";
import { subtaskSchema, taskSchema } from "./tasks";

/** The task fields people can change. Everything else on a task follows from these. */
export const TASK_CHANGE_FIELDS = [
  "title",
  "description",
  "status",
  "priority",
  "dueDate",
  "labels",
  "assigneeId",
  "subtasks",
] as const;
export const taskChangeFieldSchema = z.enum(TASK_CHANGE_FIELDS);
export type TaskChangeField = z.infer<typeof taskChangeFieldSchema>;

export const TASK_CHANGE_ACTIONS = ["created", "updated", "deleted", "restored"] as const;

// person: someone edited the task. ai: someone approved an AI proposal. membership: the person the
// task was assigned to left the workspace.
export const TASK_CHANGE_SOURCES = ["person", "ai", "membership"] as const;
export const taskChangeSourceSchema = z.enum(TASK_CHANGE_SOURCES);
export type TaskChangeSource = z.infer<typeof taskChangeSourceSchema>;

const fieldValueSchema = z.union([
  z.string(),
  z.null(),
  z.array(z.string()),
  z.array(subtaskSchema),
]);

export const taskFieldChangeSchema = z.object({
  field: taskChangeFieldSchema,
  before: fieldValueSchema,
  after: fieldValueSchema,
});
export type TaskFieldChange = z.infer<typeof taskFieldChangeSchema>;

export const taskChangeSchema = z.object({
  id: z.string(),
  action: z.enum(TASK_CHANGE_ACTIONS),
  source: taskChangeSourceSchema,
  actor: z.object({ id: z.string(), name: z.string().nullable() }),
  version: z.number().int().nonnegative(),
  fields: z.array(taskFieldChangeSchema),
  /** The change that this one took back. */
  undoOf: z.string().nullable().default(null),
  createdAt: z.string(),
});
export type TaskChange = z.infer<typeof taskChangeSchema>;

// GET /workspaces/:workspaceId/tasks/:taskId/history, newest first.
export const taskHistoryQuerySchema = z.object({
  /** Only changes older than this task version: the nextBefore of the previous page. */
  before: z.coerce.number().int().nonnegative().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type TaskHistoryQuery = z.infer<typeof taskHistoryQuerySchema>;

export const taskHistoryResponseSchema = z.object({
  items: z.array(taskChangeSchema),
  nextBefore: z.number().int().nonnegative().nullable(),
});
export type TaskHistoryResponse = z.infer<typeof taskHistoryResponseSchema>;

// POST /workspaces/:workspaceId/changes/:changeId/undo. An approved AI proposal is undone as a whole,
// so more than one task can come back.
export const undoChangeResponseSchema = z.object({ tasks: z.array(taskSchema) });
export type UndoChangeResponse = z.infer<typeof undoChangeResponseSchema>;

/** How long a deleted task can be restored. After that it is gone, and so is its history. */
export const RESTORE_DAYS = 30;

// GET /workspaces/:workspaceId/deleted-tasks, newest first.
export const deletedTaskSchema = z.object({
  id: z.string(),
  title: z.string(),
  deletedBy: z.string().nullable(),
  deletedAt: z.string(),
});
export type DeletedTask = z.infer<typeof deletedTaskSchema>;
export const deletedTaskListSchema = z.object({ items: z.array(deletedTaskSchema) });
export type DeletedTaskList = z.infer<typeof deletedTaskListSchema>;
