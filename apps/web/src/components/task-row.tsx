import type { Task } from "@tasksight/shared";
import { PriorityBadge } from "@/components/priority-badge";
import { DueDate } from "@/components/due-date";

export function TaskRow({ task, onOpen }: { task: Task; onOpen: (task: Task) => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(task)}
        className="flex w-full items-center justify-between gap-3 rounded-md py-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className="min-w-0 truncate text-sm font-medium">{task.title}</span>
        <span className="flex shrink-0 items-center gap-3">
          <PriorityBadge priority={task.priority} />
          {task.dueDate && <DueDate dueDate={task.dueDate} done={task.status === "done"} />}
        </span>
      </button>
    </li>
  );
}
