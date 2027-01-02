"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { RESTORE_DAYS, deletedTaskListSchema, type DeletedTask } from "@tasksight/shared";
import { ApiError, fetchApi } from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export function DeletedTasks({ workspaceId }: { workspaceId: string }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const url = `/workspaces/${workspaceId}/deleted-tasks`;

  const query = useQuery({
    // Starts like every task query, so deleting a task also refreshes this list.
    queryKey: ["tasks", workspaceId, "deleted"],
    queryFn: async () => {
      const parsed = deletedTaskListSchema.safeParse(await fetchApi<unknown>(url));
      if (!parsed.success) throw new ApiError("INTERNAL", "Unexpected response from the server");
      return parsed.data.items;
    },
    enabled: open,
    staleTime: 0,
  });

  const restore = useMutation({
    mutationFn: (task: DeletedTask) =>
      fetchApi<unknown>(`${url}/${task.id}/restore`, { method: "POST" }),
    // Also after an error, because someone else may have restored the task first.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["tasks", workspaceId] }),
  });
  const error = restore.error ?? query.error;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        restore.reset();
      }}
    >
      <DialogTrigger render={<Button variant="outline" />}>
        <Trash2 /> Recently deleted
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Recently deleted</DialogTitle>
          <DialogDescription>
            A deleted task can be restored for {RESTORE_DAYS} days. After that it is gone for good.
          </DialogDescription>
        </DialogHeader>
        <p role="status" className={restore.isSuccess ? "text-sm" : "sr-only"}>
          {restore.isSuccess && `"${restore.variables.title}" is back on the board.`}
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error instanceof ApiError ? error.message : "Something went wrong. Try again."}
          </p>
        )}
        {query.isLoading && <p className="text-sm text-muted-foreground">Loading...</p>}
        {query.data?.length === 0 && (
          <p className="text-sm text-muted-foreground">No deleted tasks.</p>
        )}
        {query.data && query.data.length > 0 && (
          <ul className="divide-y">
            {query.data.map((task) => (
              <li key={task.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-medium break-words">{task.title}</p>
                  <p className="text-xs text-muted-foreground">
                    Deleted by {task.deletedBy ?? "someone"} on{" "}
                    {new Date(task.deletedAt).toLocaleDateString(undefined, {
                      dateStyle: "medium",
                    })}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`Restore ${task.title}`}
                  disabled={restore.isPending}
                  onClick={() => restore.mutate(task)}
                >
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
