import type { Task } from "@tasksight/shared";
import { cn } from "cn";

const PRIORITY: Record<Task["priority"], { label: string; dot: string }> = {
  high: { label: "High", dot: "bg-coral" },
  medium: { label: "Medium", dot: "bg-primary" },
  low: { label: "Low", dot: "bg-muted-foreground/50" },
};

/** Neutral pill with a dot. `dotOnly` is for dense lists. Coral is for things needing action. */
export function PriorityBadge({
  priority,
  dotOnly = false,
  className,
}: {
  priority: Task["priority"];
  dotOnly?: boolean;
  className?: string;
}) {
  const p = PRIORITY[priority];
  if (dotOnly) {
    return (
      <span title={`${p.label} priority`} className={cn("inline-flex", className)}>
        <span aria-hidden="true" className={cn("size-2 rounded-full", p.dot)} />
        <span className="sr-only">{p.label} priority</span>
      </span>
    );
  }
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
