"use client";

import { AiUsageResponse } from "@tasksight/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Activity, Coins, DollarSign, Clock } from "lucide-react";

function formatCurrency(val: number | null) {
  if (val === null) return "Unpriced";
  return `$${val.toFixed(4)}`;
}

function formatLatency(val: number | null) {
  if (val === null) return "N/A";
  return `${val}ms`;
}

const FEATURE_LABELS: Record<string, string> = {
  parse_task: "Quick Add",
  subtasks: "Subtasks",
  ask: "Insight (RAG)",
  agent: "Agent",
  embed: "Embeddings",
};

export function AiUsageDashboard({ data }: { data: AiUsageResponse }) {
  const features = ["parse_task", "subtasks", "ask", "agent", "embed"] as const;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Calls</CardTitle>
            <Activity className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data.total.calls.toLocaleString()}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              Estimated Cost at paid-tier prices
            </CardTitle>
            <DollarSign className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(data.total.estCost)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Tokens</CardTitle>
            <Coins className="h-4 w-4 text-amber-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {(data.total.tokensIn + data.total.tokensOut).toLocaleString()}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Daily Quota</CardTitle>
            <Clock className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {data.quota.usedToday}{" "}
              <span className="text-sm text-muted-foreground font-normal">
                / {data.quota.limit}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Usage by Feature</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-muted-foreground uppercase bg-muted/50 border-b">
              <tr>
                <th className="px-4 py-3 font-medium">Feature</th>
                <th className="px-4 py-3 font-medium text-right">Calls</th>
                <th className="px-4 py-3 font-medium text-right">Cost at paid-tier prices</th>
                <th className="px-4 py-3 font-medium text-right">Tokens (In/Out)</th>
                <th className="px-4 py-3 font-medium text-right">p95 Latency</th>
                <th className="px-4 py-3 font-medium text-right">Cache / Samples</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {features.map((key) => {
                const metrics = data.byFeature[key];
                if (!metrics) return null;
                return (
                  <tr key={key} className="hover:bg-muted/50 transition-colors">
                    <td className="px-4 py-3 font-medium">{FEATURE_LABELS[key] || key}</td>
                    <td className="px-4 py-3 text-right">{metrics.calls.toLocaleString()}</td>
                    <td className="px-4 py-3 text-right">{formatCurrency(metrics.estCost)}</td>
                    <td className="px-4 py-3 text-right">
                      {metrics.tokensIn.toLocaleString()} / {metrics.tokensOut.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right">{formatLatency(metrics.p95LatencyMs)}</td>
                    <td className="px-4 py-3 text-right text-muted-foreground">
                      {metrics.cacheHits} / {metrics.samples}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
