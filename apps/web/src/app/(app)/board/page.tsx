"use client";

import { Suspense, useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Task, TaskStatus, taskResponseSchema, taskStatusSchema } from "@tasksight/shared";
import {
  DndContext,
  DragEndEvent,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { useAuth } from "@/lib/auth-context";
import { ApiError, fetchApi } from "@/lib/api";
import {
  EMPTY_FILTERS,
  MAX_TASKS,
  fetchAllTasks,
  type TaskFilters,
  type TaskList,
} from "@/lib/tasks-api";
import { useWorkspaceDetail } from "@/lib/use-workspace-detail";
import { BoardFilters } from "@/components/board-filters";
import { DeletedTasks } from "@/components/deleted-tasks";
import { KanbanColumn } from "@/components/kanban-column";
import { PageShell } from "@/components/page-shell";
import { TaskDialog } from "@/components/task-dialog";
import { NoWorkspace } from "@/components/no-workspace";
import { Button } from "@/components/ui/button";

const COLUMNS: { id: TaskStatus; title: string }[] = [
  { id: "todo", title: "To do" },
  { id: "in_progress", title: "In progress" },
  { id: "done", title: "Done" },
];

export default function KanbanPage() {
  const { workspaceId } = useAuth();
  if (!workspaceId) return <NoWorkspace />;
  return (
    <Suspense fallback={<p className="text-muted-foreground">Loading board...</p>}>
      <Board key={workspaceId} workspaceId={workspaceId} />
    </Suspense>
  );
}

function Board({ workspaceId }: { workspaceId: string }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [moveError, setMoveError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogTask, setDialogTask] = useState<Task | null>(null);
  const [filters, setFilters] = useState<TaskFilters>(EMPTY_FILTERS);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  );

  const { role, members } = useWorkspaceDetail();
  const canWrite = role === "owner" || role === "member";
  const memberNames = Object.fromEntries(members.map((m) => [m.userId, m.name]));

  const tasksKey = ["tasks", workspaceId, filters] as const;

  const { data, isLoading, error } = useQuery({
    queryKey: tasksKey,
    queryFn: () => fetchAllTasks(workspaceId, filters),
    placeholderData: keepPreviousData,
  });

  // Handle auto-opening a task from the URL (e.g. from a chat citation)
  useEffect(() => {
    const taskIdParam = searchParams.get("taskId");
    if (taskIdParam && data?.items) {
      const task = data.items.find((t) => t.id === taskIdParam);
      if (task) {
        // Deferring the state update prevents the react-hooks/set-state-in-effect error
        const timer = setTimeout(() => {
          setDialogTask(task);
          setDialogOpen(true);
          // Open once. If the id stayed in the URL, every task refetch would reopen the dialog.
          router.replace("/board", { scroll: false });
        }, 0);
        return () => clearTimeout(timer);
      }
    }
  }, [searchParams, data, router]);

  const mutation = useMutation({
    // One move at a time, so that a second move starts from the version the first one saved.
    scope: { id: "move-task" },
    mutationFn: async ({ taskId, status }: { taskId: string; status: TaskStatus }) => {
      const baseVersion = queryClient
        .getQueryData<TaskList>(tasksKey)
        ?.items.find((t) => t.id === taskId)?.version;
      const raw = await fetchApi<unknown>(`/workspaces/${workspaceId}/tasks/${taskId}`, {
        method: "PATCH",
        body: JSON.stringify({ status, baseVersion }),
      });
      return taskResponseSchema.parse(raw).task;
    },
    onSuccess: (saved) => {
      queryClient.setQueryData<TaskList>(
        tasksKey,
        (list) =>
          list && {
            ...list,
            items: list.items.map((t) =>
              t.id === saved.id ? { ...t, version: saved.version } : t,
            ),
          },
      );
    },
    onMutate: async ({ taskId, status }) => {
      setMoveError(null);
      await queryClient.cancelQueries({ queryKey: ["tasks", workspaceId] });
      const previousData = queryClient.getQueryData<TaskList>(tasksKey);

      if (previousData) {
        queryClient.setQueryData<TaskList>(tasksKey, {
          ...previousData,
          items: previousData.items.map((t) => (t.id === taskId ? { ...t, status } : t)),
        });
      }
      return { previousData };
    },
    onError: (err, _vars, context) => {
      setMoveError(err instanceof ApiError ? err.message : "Could not move the task");
      if (context?.previousData) {
        queryClient.setQueryData(tasksKey, context.previousData);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["tasks", workspaceId] });
    },
  });

  function openCreate() {
    setDialogTask(null);
    setDialogOpen(true);
  }

  function openEdit(task: Task) {
    setDialogTask(task);
    setDialogOpen(true);
  }

  function handleDragEnd(event: DragEndEvent) {
    if (!canWrite) return;

    const { active, over } = event;
    if (!over) return;

    const taskId = String(active.id);
    const overData = over.data.current;
    const target = overData?.type === "Task" ? overData.task?.status : over.id;
    const parsed = taskStatusSchema.safeParse(target);
    if (!parsed.success) return;
    const newStatus = parsed.data;

    const task = data?.items.find((t) => t.id === taskId);
    if (task && task.status !== newStatus) {
      mutation.mutate({ taskId, status: newStatus });
    }
  }

  const tasks = data?.items ?? [];

  return (
    <PageShell
      title="Board"
      description={role === "viewer" ? "You have view-only access to this workspace." : undefined}
      className="h-full min-h-[28rem]"
      actions={
        canWrite && (
          <>
            <DeletedTasks workspaceId={workspaceId} />
            <Button onClick={openCreate}>
              <Plus /> New task
            </Button>
          </>
        )
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <BoardFilters value={filters} onChange={setFilters} members={members} />

        {moveError && (
          <p role="alert" className="text-sm text-destructive">
            {moveError}
          </p>
        )}

        {data?.truncated && (
          <p className="text-sm text-muted-foreground">
            Showing the first {MAX_TASKS} tasks. Use the filters to narrow the list.
          </p>
        )}

        {isLoading && <p className="text-muted-foreground">Loading tasks...</p>}

        {error && !isLoading && (
          <p role="alert" className="text-destructive">
            Could not load tasks. {error instanceof ApiError ? error.message : ""}
          </p>
        )}

        {!isLoading && !error && (
          <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
            <div className="flex min-h-0 flex-1 gap-4 overflow-x-auto pb-1">
              {COLUMNS.map((col) => (
                <KanbanColumn
                  key={col.id}
                  id={col.id}
                  title={col.title}
                  tasks={tasks.filter((t) => t.status === col.id)}
                  disabled={!canWrite}
                  onOpenTask={openEdit}
                  memberNames={memberNames}
                />
              ))}
            </div>
          </DndContext>
        )}
      </div>

      <TaskDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        task={dialogTask}
        readOnly={!canWrite}
      />
    </PageShell>
  );
}
