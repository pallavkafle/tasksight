import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { CalendarIcon } from "lucide-react";
import { cn } from "cn";

/** Due date with relative labels. Overdue is the only coral text in the app. */
export function DueDate({
  dueDate,
  done = false,
  className,
}: {
  dueDate: string;
  done?: boolean;
  className?: string;
}) {
  const date = parseISO(dueDate);
  const days = differenceInCalendarDays(date, new Date());
  const overdue = !done && days < 0;
  const today = !done && days === 0;

  let label = format(date, "MMM d");
  if (overdue) label = `Overdue · ${label}`;
  else if (today) label = "Today";
  else if (!done && days === 1) label = "Tomorrow";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs tabular-nums",
        overdue ? "font-medium text-coral-ink" : today ? "font-medium" : "text-muted-foreground",
        className,
      )}
    >
      <CalendarIcon className="size-3" aria-hidden="true" />
      {label}
    </span>
  );
}
