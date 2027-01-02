"use client";

import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { taskHistoryResponseSchema } from "@tasksight/shared";
import { ApiError, fetchApi } from "@/lib/api";
import { describeChange } from "@/lib/task-history";
import { useWorkspaceDetail } from "@/lib/use-workspace-detail";
import { Button } from "@/components/ui/button";

export function TaskHistory({ workspaceId, taskId }: { workspaceId: string; taskId: string }) {
  const [open, setOpen] = useState(false);
  const { members } = useWorkspaceDetail();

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

  const names = new Map(members.map((member) => [member.userId, member.name]));
  const changes = query.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <details className="border-t pt-3" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer rounded-md text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        History
      </summary>
      <div className="mt-2 space-y-3">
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
