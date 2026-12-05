"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { Plus } from "lucide-react";
import { taskStatsResponseSchema, type Task } from "@tasksight/shared";
import { useAuth } from "@/lib/auth-context";
import { ApiError, fetchApi } from "@/lib/api";
import { EMPTY_FILTERS, fetchAllTasks } from "@/lib/tasks-api";
import { useWorkspaceDetail } from "@/lib/use-workspace-detail";
import { DashboardStats } from "@/components/dashboard-stats";
import { DashboardChart } from "@/components/dashboard-chart";
import { PageShell } from "@/components/page-shell";
import { TaskRow } from "@/components/task-row";
import { TaskDialog } from "@/components/task-dialog";
import { NoWorkspace } from "@/components/no-workspace";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const LIST_LIMIT = 8;

function browserTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!tz) return "UTC";
    // Some browsers still report the old spelling for Nepal.
    return tz === "Asia/Katmandu" ? "Asia/Kathmandu" : tz;
  } catch {
    return "UTC";
  }
}

function dayLabel(date: string): string {
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString("en-US", { weekday: "short" });
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

const QUOTES = [
  { text: "Lost time is never found again.", author: "Benjamin Franklin" },
  { text: "You may delay, but time will not.", author: "Benjamin Franklin" },
  { text: "While we are postponing, life speeds by.", author: "Seneca" },
  { text: "Plans are nothing; planning is everything.", author: "Dwight D. Eisenhower" },
  { text: "Start where you are. Use what you have. Do what you can.", author: "Arthur Ashe" },
  { text: "The sun's rays do not burn until brought to a focus.", author: "Alexander Graham Bell" },
  { text: "A journey of a thousand miles begins with a single step.", author: "Lao Tzu" },
  {
    text: "Time is the scarcest resource, and unless it is managed, nothing else can be managed.",
    author: "Peter Drucker",
  },
];

// One quote per calendar day.
function todaysQuote() {
  const now = new Date();
  const dayOfYear = Math.floor(
    (now.getTime() - new Date(now.getFullYear(), 0, 0).getTime()) / 86_400_000,
  );
  return QUOTES[dayOfYear % QUOTES.length];
}

function DailyQuote() {
  const quote = todaysQuote();
  if (!quote) return null;
  return (
    <span>
      <span className="italic">&ldquo;{quote.text}&rdquo;</span> &mdash; {quote.author}
    </span>
  );
}

function daysUntil(task: Task): number | null {
  return task.dueDate ? differenceInCalendarDays(parseISO(task.dueDate), new Date()) : null;
}

function TaskListCard({
  title,
  tasks,
  empty,
  onOpen,
}: {
  title: string;
  tasks: Task[];
  empty: string;
  onOpen: (task: Task) => void;
}) {
  const shown = tasks.slice(0, LIST_LIMIT);
  const extra = tasks.length - shown.length;
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>
          {title}{" "}
          <span className="font-normal text-muted-foreground tabular-nums">{tasks.length}</span>
        </CardTitle>
        {extra > 0 && (
          <CardAction>
            <Link href="/board" className="text-xs text-primary underline-offset-4 hover:underline">
              +{extra} more
            </Link>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="min-h-0 flex-1 overflow-y-auto">
        {shown.length === 0 ? (
          <p className="py-4 text-center text-xs text-muted-foreground">{empty}</p>
        ) : (
          <ul className="-my-1 divide-y">
            {shown.map((task) => (
              <TaskRow key={task.id} task={task} onOpen={onOpen} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export default function DashboardPage() {
  const { workspaceId } = useAuth();
  if (!workspaceId) return <NoWorkspace />;
  return <Dashboard key={workspaceId} workspaceId={workspaceId} />;
}

function Dashboard({ workspaceId }: { workspaceId: string }) {
  const { user } = useAuth();
  const { role } = useWorkspaceDetail();
  const canWrite = role === "owner" || role === "member";

  const [tz] = useState(browserTimeZone);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogTask, setDialogTask] = useState<Task | null>(null);

  // Both keys start with ["tasks", workspaceId], so saving or moving a task refreshes them.
  const stats = useQuery({
    queryKey: ["tasks", workspaceId, "stats", tz],
    queryFn: async () => {
      const raw = await fetchApi<unknown>(
        `/workspaces/${workspaceId}/tasks/stats?tz=${encodeURIComponent(tz)}`,
      );
      const parsed = taskStatsResponseSchema.safeParse(raw);
      if (!parsed.success) throw new ApiError("INTERNAL", "Unexpected response from the server");
      return parsed.data;
    },
  });

  const tasks = useQuery({
    queryKey: ["tasks", workspaceId, "dashboard"],
    queryFn: () => fetchAllTasks(workspaceId, EMPTY_FILTERS),
  });

  function openTask(task: Task | null) {
    setDialogTask(task);
    setDialogOpen(true);
  }

  const open = (tasks.data?.items ?? []).filter((t) => t.status !== "done");
  const overdue = open
    .filter((t) => {
      const d = daysUntil(t);
      return d !== null && d < 0;
    })
    .sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""));
  const dueThisWeek = open.filter((t) => {
    const d = daysUntil(t);
    return d !== null && d >= 0 && d <= 6;
  }).length;
  const inProgress = open.filter((t) => t.status === "in_progress");

  const rawName = user?.name.split(" ")[0] ?? "";
  const firstName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
  const chartData = (stats.data?.completedByDay ?? []).map((d) => ({
    date: dayLabel(d.date),
    completed: d.count,
  }));
  const failed = stats.error ?? tasks.error;
  const loading = stats.isLoading || tasks.isLoading;

  return (
    <PageShell
      title={`Good ${greeting()}${firstName ? `, ${firstName}` : ""}`}
      className="lg:h-full lg:min-h-[34rem]"
      description={<DailyQuote />}
      actions={
        canWrite && (
          <Button onClick={() => openTask(null)}>
            <Plus /> New task
          </Button>
        )
      }
    >
      {failed && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-sm text-destructive"
        >
          <span>
            Could not load the dashboard. {failed instanceof ApiError ? failed.message : ""}
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              void stats.refetch();
              void tasks.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      )}

      {loading && (
        <div role="status" className="space-y-3">
          <p className="sr-only">Loading dashboard</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h-[62px] rounded-xl bg-muted motion-safe:animate-pulse" />
            ))}
          </div>
          <div className="h-56 rounded-xl bg-muted motion-safe:animate-pulse" />
        </div>
      )}

      {stats.data && tasks.data && (
        <>
          <DashboardStats stats={stats.data} overdue={overdue.length} dueThisWeek={dueThisWeek} />

          <div className="grid gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-3 lg:grid-rows-1">
            <TaskListCard
              title="Overdue"
              tasks={overdue}
              empty="Nothing overdue."
              onOpen={openTask}
            />
            <TaskListCard
              title="In progress"
              tasks={inProgress}
              empty={stats.data.total === 0 ? "No tasks yet." : "Nothing in progress."}
              onOpen={openTask}
            />
            <DashboardChart data={chartData} />
          </div>
        </>
      )}

      <TaskDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        task={dialogTask}
        readOnly={!canWrite}
      />
    </PageShell>
  );
}
