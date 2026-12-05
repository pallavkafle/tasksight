"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Task } from "@tasksight/shared";
import { CheckCircle2, GripVertical } from "lucide-react";
import { PriorityBadge } from "@/components/priority-badge";
import { DueDate } from "@/components/due-date";

interface TaskCardProps {
  task: Task;
  disabled?: boolean;
  onOpen?: (task: Task) => void;
  memberNames?: Record<string, string>;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.charAt(0) ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? "") : "";
  return (first + last).toUpperCase() || "?";
}

export function TaskCard({ task, disabled, onOpen, memberNames }: TaskCardProps) {
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: task.id,
    data: { type: "Task", task },
    disabled: !!disabled,
  });

  const style = {
    transition,
    transform: CSS.Transform.toString(transform),
  };

  if (isDragging) {
    return (
      <div
        ref={setNodeRef}
        style={style}
        className="h-[100px] rounded-xl border-2 border-primary/50 bg-card opacity-40"
      />
    );
  }

  const done = task.status === "done";
  const assigneeName = task.assigneeId ? memberNames?.[task.assigneeId] : undefined;
  const subtaskTotal = task.subtasks.length;
  const subtaskDone = task.subtasks.filter((s) => s.done).length;
  const subtaskPercent = subtaskTotal === 0 ? 0 : Math.round((subtaskDone / subtaskTotal) * 100);
  const shownLabels = task.labels.slice(0, 3);
  const extraLabels = task.labels.length - shownLabels.length;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={() => onOpen?.(task)}
      onKeyDown={(e) => {
        if (e.key === "Enter") onOpen?.(task);
      }}
      className={`group relative flex flex-col gap-2 rounded-lg border bg-card p-3 shadow-card transition-colors hover:border-primary/50 ${
        disabled ? "cursor-default" : "cursor-grab active:cursor-grabbing"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          {done && (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          )}
          <span
            className={`text-[13px] font-medium leading-snug ${
              done ? "text-muted-foreground line-through" : ""
            }`}
          >
            {task.title}
            {done && <span className="sr-only"> (done)</span>}
          </span>
        </div>
        <GripVertical className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
      </div>

      {shownLabels.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {shownLabels.map((label) => (
            <span
              key={label}
              className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"
            >
              {label}
            </span>
          ))}
          {extraLabels > 0 && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              +{extraLabels}
            </span>
          )}
        </div>
      )}

      {subtaskTotal > 0 && (
        <div className="space-y-1">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Subtasks</span>
            <span className="tabular-nums">
              {subtaskDone}/{subtaskTotal}
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Subtask progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={subtaskPercent}
            className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: `${subtaskPercent}%` }}
            />
          </div>
        </div>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-0.5">
        <PriorityBadge priority={task.priority} />
        {task.dueDate && <DueDate dueDate={task.dueDate} done={done} />}

        {task.assigneeId && (
          <span
            title={assigneeName ?? "Former member"}
            aria-label={`Assigned to ${assigneeName ?? "a former member"}`}
            className="ml-auto flex size-6 items-center justify-center rounded-full bg-accent text-[10px] font-semibold text-primary"
          >
            {assigneeName ? initials(assigneeName) : "?"}
          </span>
        )}
      </div>
    </div>
  );
}
