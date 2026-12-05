"use client";

import { AlertCircle, CalendarClock, CheckCircle2, Clock } from "lucide-react";
import type { TaskStatsResponse } from "@tasksight/shared";
import { StatCard } from "@/components/stat-card";

interface DashboardStatsProps {
  stats: TaskStatsResponse;
  overdue: number;
  dueThisWeek: number;
}

export function DashboardStats({ stats, overdue, dueThisWeek }: DashboardStatsProps) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard
        label="Overdue"
        value={overdue}
        tone={overdue > 0 ? "alert" : "default"}
        icon={<AlertCircle className="size-4" />}
      />
      <StatCard
        label="Due this week"
        value={dueThisWeek}
        hint="Next 7 days"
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
        hint="Last 7 days"
        icon={<CheckCircle2 className="size-4" />}
      />
    </div>
  );
}
