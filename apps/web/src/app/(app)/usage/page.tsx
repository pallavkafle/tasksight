"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity } from "lucide-react";
import { aiUsageResponseSchema } from "@tasksight/shared";
import { fetchApi } from "@/lib/api";
import { AiUsageDashboard } from "@/components/ai-usage-dashboard";
import { EmptyState } from "@/components/empty-state";
import { PageShell } from "@/components/page-shell";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";

const RANGES = [
  { value: "1", label: "Last 24 hours" },
  { value: "7", label: "Last 7 days" },
  { value: "14", label: "Last 14 days" },
  { value: "30", label: "Last 30 days" },
];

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
      return parsed.data;
    },
  });

  return (
    <PageShell
      title="AI usage"
      description="Calls, tokens, cost and daily quota."
      actions={
        <Select
          ariaLabel="Time range"
          className="w-40"
          value={String(days)}
          options={RANGES}
          onValueChange={(v) => setDays(Number(v))}
        />
      }
    >
      {isLoading && <p className="text-sm text-muted-foreground">Loading usage data...</p>}

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-xl bg-destructive/10 px-4 py-2.5 text-sm text-destructive"
        >
          <p>Failed to load usage data. {error instanceof Error ? error.message : ""}</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            Retry
          </Button>
        </div>
      )}

      {data && data.total.calls === 0 && (
        <EmptyState
          icon={<Activity className="size-5" />}
          title="No usage yet"
          description="Use the AI features to start tracking tokens and cost."
        />
      )}

      {data && data.total.calls > 0 && <AiUsageDashboard data={data} />}
    </PageShell>
  );
}
