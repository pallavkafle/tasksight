import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { CalendarIcon } from "lucide-react";
import { cn } from "cn";

/** Due date with relative labels. `compact` is for dense lists ("3d late"). */
export function DueDate({
  dueDate,
  done = false,
  compact = false,
  className,
}: {
  dueDate: string;
  done?: boolean;
  compact?: boolean;
  className?: string;
}) {
  const date = parseISO(dueDate);
  const days = differenceInCalendarDays(date, new Date());
  const overdue = !done && days < 0;
  const today = !done && days === 0;

  let label = format(date, "MMM d");
  if (overdue) label = compact ? `${-days}d late` : `Overdue · ${label}`;
  else if (today) label = "Today";
  else if (!done && days === 1) label = "Tomorrow";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs whitespace-nowrap tabular-nums",
        overdue ? "font-medium text-coral-ink" : today ? "font-medium" : "text-muted-foreground",
        className,
      )}
    >
      {!compact && <CalendarIcon className="size-3" aria-hidden="true" />}
      {label}
    </span>
  );
}
