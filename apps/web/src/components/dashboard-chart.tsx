"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "cn";

export interface ChartPoint {
  date: string;
  completed: number;
}

export function DashboardChart({ data, className }: { data: ChartPoint[]; className?: string }) {
  const total = data.reduce((sum, d) => sum + d.completed, 0);
  const summary = data.map((d) => `${d.date}: ${d.completed}`).join(", ");

  return (
    <Card size="sm" className={cn(className)}>
      <CardHeader>
        <CardTitle>
          Weekly progress{" "}
          <span className="font-normal text-muted-foreground">tasks completed, last 7 days</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="relative min-h-[140px] flex-1">
        <div
          role="img"
          aria-label={`Tasks completed per day. ${summary}`}
          className="absolute inset-x-3 top-0 bottom-0"
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="colorCompleted" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--brand)" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="var(--brand)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
              <XAxis
                dataKey="date"
                stroke="var(--muted-foreground)"
                fontSize={12}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                stroke="var(--muted-foreground)"
                fontSize={12}
                tickLine={false}
                axisLine={false}
                allowDecimals={false}
                domain={[0, (max: number) => Math.max(max, 3)]}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "var(--popover)",
                  borderColor: "var(--border)",
                  borderRadius: 8,
                  fontSize: 12,
                }}
                itemStyle={{ color: "var(--text)" }}
              />
              <Area
                type="monotone"
                dataKey="completed"
                name="Completed"
                stroke="var(--brand)"
                strokeWidth={2}
                fill="url(#colorCompleted)"
                dot={{ r: 3, fill: "var(--brand)", strokeWidth: 0 }}
                activeDot={{ r: 5 }}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        {total === 0 && (
          <p className="absolute inset-x-0 top-1/3 text-center text-xs text-muted-foreground">
            Nothing completed this week.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
