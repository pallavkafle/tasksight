"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchApi } from "@/lib/api";
import { aiUsageResponseSchema, AiUsageResponse } from "@tasksight/shared";
import { AiUsageDashboard } from "@/components/ai-usage-dashboard";
import { Button } from "@/components/ui/button";
import { Activity } from "lucide-react";

export default function UsagePage() {
  const [days, setDays] = useState(7);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["ai-usage", days],
    queryFn: async () => {
      const raw = await fetchApi<unknown>(`/ai/usage?days=${days}`);
      const parsed = aiUsageResponseSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error("Invalid response format from server");
      }
      return parsed.data as AiUsageResponse;
    },
  });

  return (
    <div className="flex flex-col gap-6 max-w-5xl mx-auto w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">AI Usage & Costs</h1>
          <p className="text-sm text-muted-foreground">
            Monitor API calls, tokens, and free-tier limits.
          </p>
        </div>
        <select
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="h-9 rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value={1}>Last 24 hours</option>
          <option value={7}>Last 7 days</option>
          <option value={14}>Last 14 days</option>
          <option value={30}>Last 30 days</option>
        </select>
      </div>

      {isLoading && <p className="text-muted-foreground">Loading usage data...</p>}

      {error && (
        <div className="rounded-lg bg-destructive/10 p-4 text-destructive flex items-center justify-between">
          <p>Failed to load usage data. {error instanceof Error ? error.message : ""}</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            Retry
          </Button>
        </div>
      )}

      {data && data.total.calls === 0 && (
        <div className="flex flex-col items-center justify-center p-12 text-center border rounded-xl bg-card">
          <Activity className="h-10 w-10 text-muted-foreground mb-4" />
          <h2 className="text-xl font-bold">No usage data yet</h2>
          <p className="text-muted-foreground mt-2">
            Use the AI features to start tracking token costs.
          </p>
        </div>
      )}

      {data && data.total.calls > 0 && <AiUsageDashboard data={data} />}
    </div>
  );
}
