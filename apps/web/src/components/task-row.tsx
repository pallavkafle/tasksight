import type { Task } from "@tasksight/shared";
import { PriorityBadge } from "@/components/priority-badge";
import { DueDate } from "@/components/due-date";

export function TaskRow({ task, onOpen }: { task: Task; onOpen: (task: Task) => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(task)}
        className="flex w-full items-center gap-2.5 rounded-md py-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <PriorityBadge priority={task.priority} dotOnly />
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{task.title}</span>
        {task.dueDate && <DueDate dueDate={task.dueDate} done={task.status === "done"} compact />}
      </button>
    </li>
  );
}
