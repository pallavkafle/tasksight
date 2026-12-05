"use client";

import { AlertCircle, CalendarClock, CheckCircle2, Clock, ListTodo } from "lucide-react";
import type { TaskStatsResponse } from "@tasksight/shared";
import { StatCard } from "@/components/stat-card";

interface DashboardStatsProps {
  stats: TaskStatsResponse;
  overdue: number;
  dueThisWeek: number;
}

export function DashboardStats({ stats, overdue, dueThisWeek }: DashboardStatsProps) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      <StatCard label="Total tasks" value={stats.total} icon={<ListTodo className="size-4" />} />
      <StatCard
        label="Overdue"
        value={overdue}
        tone={overdue > 0 ? "alert" : "default"}
        icon={<AlertCircle className="size-4" />}
      />
      <StatCard
        label="Due this week"
        value={dueThisWeek}
        icon={<CalendarClock className="size-4" />}
      />
      <StatCard
        label="In progress"
        value={stats.counts.in_progress}
        icon={<Clock className="size-4" />}
      />
      <StatCard
        label="Done this week"
        value={stats.completedLast7Days}
        icon={<CheckCircle2 className="size-4" />}
      />
    </div>
  );
}
