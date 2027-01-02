"use client";

import { useState } from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  taskHistoryResponseSchema,
  undoChangeResponseSchema,
  type Task,
  type TaskChange,
} from "@tasksight/shared";
import { ApiError, fetchApi } from "@/lib/api";
import { canUndo, describeChange } from "@/lib/task-history";
import { useWorkspaceDetail } from "@/lib/use-workspace-detail";
import { Button } from "@/components/ui/button";

// An approved proposal can have changed several tasks, and is taken back as a whole.
const undoLabel = ({ source }: TaskChange) => (source === "ai" ? "Undo whole proposal" : "Undo");

export function TaskHistory({
  workspaceId,
  taskId,
  readOnly,
  onUndone,
}: {
  workspaceId: string;
  taskId: string;
  readOnly: boolean;
  onUndone: (task: Task) => void;
}) {
  const [open, setOpen] = useState(false);
  const { members } = useWorkspaceDetail();
  const queryClient = useQueryClient();

  const query = useInfiniteQuery({
    // Starts like every task query, so saving a task also refreshes its history.
    queryKey: ["tasks", workspaceId, "history", taskId],
    queryFn: async ({ pageParam }) => {
      const before = pageParam === null ? "" : `?before=${pageParam}`;
      const parsed = taskHistoryResponseSchema.safeParse(
        await fetchApi<unknown>(`/workspaces/${workspaceId}/tasks/${taskId}/history${before}`),
      );
      if (!parsed.success) throw new ApiError("INTERNAL", "Unexpected response from the server");
      return parsed.data;
    },
    initialPageParam: null as number | null,
    getNextPageParam: (page) => page.nextBefore,
    enabled: open,
    staleTime: 0,
  });

  const undo = useMutation({
    mutationFn: async (change: TaskChange) => {
      const parsed = undoChangeResponseSchema.safeParse(
        await fetchApi<unknown>(`/workspaces/${workspaceId}/changes/${change.id}/undo`, {
          method: "POST",
        }),
      );
      if (!parsed.success) throw new ApiError("INTERNAL", "Unexpected response from the server");
      return parsed.data.tasks;
    },
    onSuccess: (tasks) => {
      const task = tasks.find(({ id }) => id === taskId);
      if (task) onUndone(task);
    },
    // Also after an error, because the history may show a change that is not on the page yet.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["tasks", workspaceId] }),
  });

  const names = new Map(members.map((member) => [member.userId, member.name]));
  const changes = query.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <details className="border-t pt-3" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer rounded-md text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        History
      </summary>
      <div className="mt-2 space-y-3">
        <p role="status" className={undo.isSuccess ? "text-sm" : "sr-only"}>
          {undo.isSuccess && "Undone."}
        </p>
        {query.isLoading && <p className="text-sm text-muted-foreground">Loading history...</p>}
        {query.isError && (
          <p role="alert" className="text-sm text-destructive">
            {query.error instanceof ApiError ? query.error.message : "Could not load the history"}
          </p>
        )}
        {query.isSuccess && changes.length === 0 && (
          <p className="text-sm text-muted-foreground">No changes recorded yet.</p>
        )}
        {changes.length > 0 && (
          <ol className="space-y-3">
            {changes.map((change) => {
              const { summary, lines } = describeChange(change, names);
              return (
                <li key={change.id} className="text-sm">
                  <p className="font-medium break-words">{summary}</p>
                  {lines.length > 0 && (
                    <ul className="break-words">
                      {lines.map((line, i) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  )}
                  <time dateTime={change.createdAt} className="text-xs text-muted-foreground">
                    {new Date(change.createdAt).toLocaleString(undefined, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </time>
                  {!readOnly && canUndo(change, changes) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="mt-1 flex"
                      aria-label={`${undoLabel(change)}: ${[summary, ...lines].join(", ")}`}
                      disabled={undo.isPending}
                      onClick={() => undo.mutate(change)}
                    >
                      {undoLabel(change)}
                    </Button>
                  )}
                  {undo.isError && undo.variables.id === change.id && (
                    <p role="alert" className="mt-1 text-destructive">
                      {undo.error instanceof ApiError
                        ? undo.error.message
                        : "Could not undo this change"}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {query.hasNextPage && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {query.isFetchingNextPage ? "Loading..." : "Show older changes"}
          </Button>
        )}
      </div>
    </details>
  );
}
