import type { Task } from "@tasksight/shared";
import { cn } from "cn";

const PRIORITY: Record<Task["priority"], { label: string; dot: string }> = {
  high: { label: "High", dot: "bg-coral" },
  medium: { label: "Medium", dot: "bg-primary" },
  low: { label: "Low", dot: "bg-muted-foreground/50" },
};

/** Neutral pill with a status dot. Coral is reserved for things that need action. */
export function PriorityBadge({
  priority,
  className,
}: {
  priority: Task["priority"];
  className?: string;
}) {
  const p = PRIORITY[priority];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-foreground",
        className,
      )}
    >
      <span aria-hidden="true" className={cn("size-1.5 rounded-full", p.dot)} />
      {p.label}
    </span>
  );
}
