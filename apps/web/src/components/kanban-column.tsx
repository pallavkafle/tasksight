"use client";

import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Task } from "@tasksight/shared";
import { TaskCard } from "./task-card";

interface KanbanColumnProps {
  id: string;
  title: string;
  tasks: Task[];
  disabled?: boolean;
  onOpenTask?: (task: Task) => void;
  memberNames?: Record<string, string>;
}

export function KanbanColumn({
  id,
  title,
  tasks,
  disabled,
  onOpenTask,
  memberNames,
}: KanbanColumnProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: id,
    data: { type: "Column", id },
  });

  return (
    <section
      aria-label={title}
      className="flex min-h-0 min-w-[260px] flex-1 flex-col rounded-xl bg-foreground/[0.05]"
    >
      <div className="flex items-center justify-between px-3 pt-3 pb-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        <span className="rounded-full bg-background px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
          {tasks.length}
        </span>
      </div>

      <div
        ref={setNodeRef}
        className={`flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2.5 pb-2.5 transition-colors ${
          isOver ? "rounded-b-xl bg-primary/5" : ""
        }`}
      >
        <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          {tasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              disabled={disabled}
              onOpen={onOpenTask}
              memberNames={memberNames}
            />
          ))}
        </SortableContext>

        {tasks.length === 0 && (
          <div className="flex h-24 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
            {disabled ? "No tasks" : "Drop tasks here"}
          </div>
        )}
      </div>
    </section>
  );
}
