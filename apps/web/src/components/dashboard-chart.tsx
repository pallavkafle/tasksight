"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export interface ChartPoint {
  date: string;
  completed: number;
}

export function DashboardChart({ data }: { data: ChartPoint[] }) {
  const total = data.reduce((sum, d) => sum + d.completed, 0);
  const summary = data.map((d) => `${d.date}: ${d.completed}`).join(", ");

  return (
    <Card>
      <CardHeader>
        <CardTitle>Weekly progress</CardTitle>
        <CardDescription>Tasks completed per day, last 7 days</CardDescription>
      </CardHeader>
      <CardContent>
        <div role="img" aria-label={`Tasks completed per day. ${summary}`} className="h-[180px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 0, left: -24, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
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
                cursor={{ fill: "var(--muted)", opacity: 0.5 }}
                contentStyle={{
                  backgroundColor: "var(--card)",
                  borderColor: "var(--border)",
                  borderRadius: 8,
                  fontSize: 12,
                }}
                itemStyle={{ color: "var(--text)" }}
              />
              <Bar
                dataKey="completed"
                name="Completed"
                radius={[4, 4, 0, 0]}
                maxBarSize={32}
                isAnimationActive={false}
              >
                {data.map((point, i) => (
                  <Cell
                    key={point.date + i}
                    fill="var(--brand)"
                    fillOpacity={i === data.length - 1 ? 1 : 0.55}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        {total === 0 && (
          <p className="mt-3 text-xs text-muted-foreground">
            Nothing completed in the last 7 days.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
