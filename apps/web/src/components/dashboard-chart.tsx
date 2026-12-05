"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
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
    <Card size="sm">
      <CardHeader>
        <CardTitle>
          Completed <span className="font-normal text-muted-foreground">last 7 days</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="relative min-h-[200px] flex-1">
        <div
          role="img"
          aria-label={`Tasks completed per day. ${summary}`}
          className="absolute inset-x-3 top-0 bottom-0"
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 20, right: 4, left: 4, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
              <XAxis
                dataKey="date"
                stroke="var(--muted-foreground)"
                fontSize={12}
                tickLine={false}
                axisLine={false}
              />
              <YAxis hide domain={[0, (max: number) => Math.max(max, 3)]} />
              <Tooltip
                cursor={{ fill: "var(--muted)", opacity: 0.6 }}
                contentStyle={{
                  backgroundColor: "var(--popover)",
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
                maxBarSize={40}
                isAnimationActive={false}
              >
                {data.map((point, i) => (
                  <Cell
                    key={point.date + i}
                    fill="var(--brand)"
                    fillOpacity={i === data.length - 1 ? 1 : 0.7}
                  />
                ))}
                <LabelList
                  dataKey="completed"
                  position="top"
                  fontSize={12}
                  fill="var(--foreground)"
                  formatter={(v: unknown) => (Number(v) > 0 ? String(v) : "")}
                />
              </Bar>
            </BarChart>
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
