"use client";

import { CheckCircle2, Clock, ListTodo, TrendingUp } from "lucide-react";
import type { TaskStatsResponse } from "@tasksight/shared";
import { StatCard } from "@/components/stat-card";
import { Sparkline } from "@/components/sparkline";

export function DashboardStats({ stats }: { stats: TaskStatsResponse }) {
  const week = stats.completedByDay.map((d) => d.count);

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard label="Total tasks" value={stats.total} icon={<ListTodo className="size-4" />} />
      <StatCard
        label="In progress"
        value={stats.counts.in_progress}
        icon={<Clock className="size-4" />}
      />
      <StatCard
        label="Done"
        value={stats.counts.done}
        hint="All time"
        icon={<CheckCircle2 className="size-4" />}
      />
      <StatCard
        label="Done this week"
        value={stats.completedLast7Days}
        hint="Last 7 days"
        icon={<TrendingUp className="size-4" />}
      >
        <Sparkline
          values={week}
          label={`Tasks completed per day over the last 7 days: ${week.join(", ")}`}
        />
      </StatCard>
    </div>
  );
}
