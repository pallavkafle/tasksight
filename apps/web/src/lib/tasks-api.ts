import {
  taskListResponseSchema,
  type Task,
  type TaskListResponse,
  type TaskPriority,
} from "@tasksight/shared";
import { ApiError, fetchApi } from "./api";

export const PAGE_SIZE = 100;
export const MAX_TASKS = 300;

export interface TaskFilters {
  priority: TaskPriority | "";
  assigneeId: string;
  label: string;
}

export const EMPTY_FILTERS: TaskFilters = { priority: "", assigneeId: "", label: "" };

export interface TaskList {
  items: Task[];
  truncated: boolean;
}

async function fetchTaskPage(
  workspaceId: string,
  params: URLSearchParams,
): Promise<TaskListResponse> {
  const raw = await fetchApi<unknown>(`/workspaces/${workspaceId}/tasks?${params.toString()}`);
  const parsed = taskListResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ApiError("INTERNAL", "Unexpected response from the server");
  }
  return parsed.data;
}

// The first few overdue and in-progress tasks. `today` is YYYY-MM-DD in the user's time zone.
export async function fetchDashboardTasks(
  workspaceId: string,
  today: string,
  limit: number,
): Promise<{ overdue: Task[]; inProgress: Task[] }> {
  const endOfYesterday = new Date(Date.parse(`${today}T00:00:00.000Z`) - 1).toISOString();
  const fetchFirst = async (params: Record<string, string>) =>
    (await fetchTaskPage(workspaceId, new URLSearchParams({ ...params, limit: String(limit) })))
      .items;
  const late = { dueTo: endOfYesterday, sort: "dueDate:asc" };

  const [inProgress, lateTodo, lateInProgress] = await Promise.all([
    fetchFirst({ status: "in_progress" }),
    fetchFirst({ status: "todo", ...late }),
    fetchFirst({ status: "in_progress", ...late }),
  ]);
  const overdue = [...lateTodo, ...lateInProgress]
    .sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""))
    .slice(0, limit);
  return { overdue, inProgress };
}

// Loads every page up to MAX_TASKS so the board is never silently cut at one page.
export async function fetchAllTasks(workspaceId: string, filters: TaskFilters): Promise<TaskList> {
  const items: Task[] = [];
  let cursor: string | null = null;

  while (items.length < MAX_TASKS) {
    const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
    if (filters.priority) params.set("priority", filters.priority);
    if (filters.assigneeId) params.set("assigneeId", filters.assigneeId);
    const label = filters.label.trim();
    if (label) params.set("label", label);
    if (cursor) params.set("cursor", cursor);

    const page = await fetchTaskPage(workspaceId, params);
    items.push(...page.items);
    cursor = page.nextCursor;
    if (!cursor) return { items, truncated: false };
  }

  return { items: items.slice(0, MAX_TASKS), truncated: true };
}
