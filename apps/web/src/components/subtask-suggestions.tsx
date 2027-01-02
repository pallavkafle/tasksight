"use client";

import { useState } from "react";
import { SUBTASK_MAX, subtasksResponseSchema, type Subtask } from "@tasksight/shared";
import { ApiError, fetchApi } from "@/lib/api";
import { useAiAccess } from "@/lib/use-ai-access";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface SubtaskSuggestionsProps {
  workspaceId: string;
  taskId: string;
  onAdd: (titles: string[]) => void;
  existingCount: number;
}

export function SubtaskSuggestions({
  workspaceId,
  taskId,
  onAdd,
  existingCount,
}: SubtaskSuggestionsProps) {
  const { noteRefusal } = useAiAccess();
  const [suggestions, setSuggestions] = useState<Subtask[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [fromSample, setFromSample] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remaining = Math.max(0, SUBTASK_MAX - existingCount);

  async function loadSuggestions() {
    setIsLoading(true);
    setError(null);
    try {
      const response = await fetchApi<unknown>("/ai/subtasks", {
        method: "POST",
        body: JSON.stringify({ taskId, workspaceId }),
      });
      const parsed = subtasksResponseSchema.safeParse(response);
      if (!parsed.success) {
        throw new ApiError("INTERNAL", "The server returned invalid subtask suggestions.");
      }
      setSuggestions(parsed.data.subtasks);
      setSelected(new Set(parsed.data.subtasks.map((_, index) => index)));
      setFromSample(parsed.data.fromSample);
    } catch (err) {
      noteRefusal(err);
      setError(err instanceof ApiError ? err.message : "Could not load suggestions. Please retry.");
    } finally {
      setIsLoading(false);
    }
  }

  function dismiss() {
    setSuggestions(null);
    setSelected(new Set());
    setFromSample(false);
    setError(null);
  }

  function toggleSuggestion(index: number, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(index);
      else next.delete(index);
      return next;
    });
  }

  function addSelected() {
    if (!suggestions || selected.size === 0 || selected.size > remaining) return;
    onAdd(suggestions.filter((_, index) => selected.has(index)).map(({ title }) => title));
    dismiss();
  }

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">Suggestions are based on this saved task.</p>
      {suggestions === null && !error && (
        <Button type="button" variant="outline" onClick={loadSuggestions} disabled={isLoading}>
          {isLoading ? "Suggesting..." : "Suggest subtasks"}
        </Button>
      )}
      {isLoading && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading suggestions...
        </p>
      )}
      {error && (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
          <Button type="button" variant="outline" onClick={loadSuggestions} disabled={isLoading}>
            Retry
          </Button>
        </div>
      )}
      {suggestions !== null && (
        <div className="space-y-3 rounded-lg border p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">Suggested subtasks</span>
            {fromSample && <Badge variant="secondary">Sample answer</Badge>}
          </div>
          {suggestions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No suggestions available.</p>
          ) : (
            <ul className="space-y-2">
              {suggestions.map((suggestion, index) => {
                const checked = selected.has(index);
                const selectionLimitReached = selected.size >= remaining && !checked;
                return (
                  <li key={`${suggestion.title}-${index}`}>
                    <label className="flex items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={selectionLimitReached}
                        onChange={(event) => toggleSuggestion(index, event.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                      />
                      <span>{suggestion.title}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={dismiss}>
              Dismiss
            </Button>
            <Button
              type="button"
              onClick={addSelected}
              disabled={
                suggestions.length === 0 ||
                selected.size === 0 ||
                selected.size > remaining ||
                remaining === 0
              }
            >
              Add selected
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
