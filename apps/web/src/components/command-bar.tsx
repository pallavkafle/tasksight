"use client";

import { useState, useEffect, useRef } from "react";
import { Sparkles, ArrowRight, Check, X, Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth-context";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, fetchApi } from "@/lib/api";
import { shouldOpenManualForm } from "@/lib/quick-add";
import { TaskDialog } from "@/components/task-dialog";
import { parseTaskResponseSchema, type ParseTaskResponse } from "@tasksight/shared";
import { useAiAccess } from "@/lib/use-ai-access";

export function CommandBar() {
  const { workspaceId } = useAuth();
  const { access, role, noteRefusal } = useAiAccess();
  const queryClient = useQueryClient();
  const [value, setValue] = useState("");
  const [isParsing, setIsParsing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmChip, setConfirmChip] = useState<ParseTaskResponse | null>(null);
  const [isManualFormOpen, setIsManualFormOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  if (role !== "owner" && role !== "member") return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!value.trim() || !workspaceId) return;

    setSaveError(null);
    if (access !== "ready") {
      setIsManualFormOpen(true);
      return;
    }
    setIsParsing(true);
    try {
      const response = await fetchApi<unknown>("/ai/parse-task", {
        method: "POST",
        body: JSON.stringify({
          text: value,
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
          workspaceId: workspaceId,
        }),
      });
      const parsed = parseTaskResponseSchema.safeParse(response);
      // A sample is not what the user typed, so treat it as a failed parse.
      if (!parsed.success || parsed.data.fromSample) {
        throw new ApiError("INTERNAL", "Unexpected response from the server");
      }
      setConfirmChip(parsed.data);
    } catch (err) {
      noteRefusal(err);
      if (shouldOpenManualForm(err)) {
        setIsManualFormOpen(true);
      } else {
        setSaveError(
          err instanceof ApiError ? err.message : "Could not create a task from that text.",
        );
      }
    } finally {
      setIsParsing(false);
    }
  }

  async function handleSave() {
    if (!confirmChip || !workspaceId) return;
    setIsSaving(true);
    try {
      await fetchApi(`/workspaces/${workspaceId}/tasks`, {
        method: "POST",
        body: JSON.stringify({
          title: confirmChip.task.title,
          priority: confirmChip.task.priority,
          dueDate: confirmChip.task.dueDate, // Passed as-is (already ISO)
          labels: confirmChip.task.labels,
          status: "todo",
        }),
      });
      queryClient.invalidateQueries({ queryKey: ["tasks", workspaceId] });
      setConfirmChip(null);
      setValue("");
      setSaveError(null);
    } catch (err) {
      setSaveError(
        err instanceof ApiError ? err.message : "Failed to save task. Please try again.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
      <TaskDialog
        open={isManualFormOpen}
        onOpenChange={setIsManualFormOpen}
        task={null}
        initialValues={{ title: value }}
        notice={
          access === "ready"
            ? "Quick add could not fill in the details. Your text is in the title, and nothing is saved yet."
            : "Your text is in the title. Add any details, then save."
        }
        onSaved={() => setValue("")}
        readOnly={false}
      />

      <div className="shrink-0 border-t bg-background px-5 py-2 md:px-6">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-2">
          {saveError && (
            <p role="alert" className="text-sm text-destructive">
              {saveError}
            </p>
          )}
          {confirmChip && (
            <div className="flex items-center justify-between rounded-xl border border-primary/30 bg-background/90 p-3 shadow-lg backdrop-blur-md animate-in slide-in-from-bottom-2 fade-in">
              <div className="flex items-center gap-3">
                <Sparkles className="h-5 w-5 text-primary" />
                <div>
                  <p className="text-sm font-medium">{confirmChip.task.title}</p>
                  <div className="flex gap-2 mt-1 flex-wrap">
                    <Badge
                      variant="outline"
                      className="text-[10px] uppercase text-amber-500 border-amber-500/30"
                    >
                      {confirmChip.task.priority}
                    </Badge>
                    {confirmChip.task.dueDate && (
                      <Badge variant="outline" className="text-[10px] text-muted-foreground">
                        {confirmChip.task.dueDate.split("T")[0]}
                      </Badge>
                    )}
                    {confirmChip.task.labels.map((l) => (
                      <Badge
                        key={l}
                        variant="outline"
                        className="text-[10px] border-primary/30 text-primary"
                      >
                        {l}
                      </Badge>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setConfirmChip(null);
                    setSaveError(null);
                  }}
                  disabled={isSaving}
                >
                  <X className="h-4 w-4" />
                </Button>
                <Button size="sm" onClick={handleSave} disabled={isSaving}>
                  {isSaving ? (
                    <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="mr-1 h-4 w-4" />
                  )}
                  Save
                </Button>
              </div>
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 rounded-xl border border-input bg-popover p-1 transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30"
          >
            {isParsing ? (
              <Loader2 className="ml-2 h-4 w-4 animate-spin text-muted-foreground" />
            ) : (
              <Plus className="ml-2 h-4 w-4 text-muted-foreground" />
            )}
            <Input
              ref={inputRef}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={
                access === "ready"
                  ? "Add a task, e.g. submit report Friday, high priority"
                  : "Add a task"
              }
              className="border-0 bg-transparent shadow-none focus-visible:ring-0 text-base"
              disabled={isParsing}
            />
            <span
              className={`hidden pr-1 text-xs whitespace-nowrap text-muted-foreground ${value ? "" : "md:inline"}`}
            >
              Ctrl K
            </span>
            <Button
              type="submit"
              size="icon"
              aria-label="Create task"
              disabled={!value.trim() || isParsing}
            >
              <ArrowRight className="h-4 w-4" />
            </Button>
          </form>
        </div>
      </div>
    </>
  );
}
