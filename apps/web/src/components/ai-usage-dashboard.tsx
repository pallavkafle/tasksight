"use client";

import { AiUsageResponse } from "@tasksight/shared";
import { Activity, Coins, DollarSign, Gauge } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/stat-card";

function money(val: number | null): string {
  if (val === null) return "n/a";
  return `$${val.toFixed(4)}`;
}

function latency(ms: number | null): string {
  if (ms === null) return "n/a";
  return `${ms.toLocaleString("en-US")} ms`;
}

const SLOW_MS = 30_000;

const FEATURE_LABELS: Record<string, string> = {
  parse_task: "Quick add",
  subtasks: "Subtasks",
  ask: "Insight",
  agent: "Agent",
  embed: "Embeddings",
};

const TH_BASE = "px-3 py-2 text-xs font-medium text-muted-foreground";
const TH = `${TH_BASE} text-right`;
const TD = "px-3 py-2 text-right tabular-nums";

export function AiUsageDashboard({ data }: { data: AiUsageResponse }) {
  const features = ["parse_task", "subtasks", "ask", "agent", "embed"] as const;
  const { usedToday, limit, embedUsedToday, embedLimit, resetsAt } = data.quota;
  const resetTime = new Date(resetsAt).toLocaleTimeString(undefined, { timeStyle: "short" });
  const quotaPct = limit > 0 ? Math.min(100, Math.round((usedToday / limit) * 100)) : 0;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Calls"
          value={data.total.calls.toLocaleString()}
          icon={<Activity className="size-4" />}
        />
        <StatCard
          label="Tokens"
          value={(data.total.tokensIn + data.total.tokensOut).toLocaleString()}
          icon={<Coins className="size-4" />}
        />
        <StatCard
          label="Est. cost"
          hint="paid-tier prices"
          value={money(data.total.estCost)}
          icon={<DollarSign className="size-4" />}
        />
        <StatCard
          label="Daily quota"
          value={`${usedToday} / ${limit}`}
          icon={<Gauge className="size-4" />}
        >
          <div
            role="progressbar"
            aria-label="Daily quota used"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={quotaPct}
            className="h-1.5 w-14 overflow-hidden rounded-full bg-muted"
          >
            <div
              className={`h-full rounded-full ${quotaPct >= 80 ? "bg-coral" : "bg-primary"}`}
              style={{ width: `${quotaPct}%` }}
            />
          </div>
        </StatCard>
      </div>

      <p className="text-xs text-muted-foreground">
        Daily limits reset at {resetTime} your time. Embeddings, which let Insight search your
        tasks, have a separate limit: {embedUsedToday} of {embedLimit} used today.
      </p>

      <Card size="sm">
        <CardHeader>
          <CardTitle>By feature</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b">
                <th className={`${TH_BASE} text-left`}>Feature</th>
                <th className={TH}>Calls</th>
                <th className={TH}>Cost</th>
                <th className={TH}>Tokens in / out</th>
                <th className={TH}>p95 latency</th>
                <th className={TH}>Cache / samples</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {features.map((key) => {
                const m = data.byFeature[key];
                if (!m) return null;
                const slow = m.p95LatencyMs !== null && m.p95LatencyMs > SLOW_MS;
                return (
                  <tr key={key} className="transition-colors hover:bg-foreground/5">
                    <td className="px-3 py-2 font-medium">{FEATURE_LABELS[key] ?? key}</td>
                    <td className={TD}>{m.calls.toLocaleString()}</td>
                    <td className={TD}>{money(m.estCost)}</td>
                    <td className={TD}>
                      {m.tokensIn.toLocaleString()} / {m.tokensOut.toLocaleString()}
                    </td>
                    <td
                      className={`${TD} ${slow ? "font-medium text-coral-ink" : ""}`}
                      title={slow ? "Slow: over 30 s" : undefined}
                    >
                      {latency(m.p95LatencyMs)}
                    </td>
                    <td className={`${TD} text-muted-foreground`}>
                      {m.cacheHits} / {m.samples}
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
