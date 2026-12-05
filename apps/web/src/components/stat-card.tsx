import type { ReactNode } from "react";
import { cn } from "cn";
import { Card, CardContent } from "@/components/ui/card";

interface StatCardProps {
  label: string;
  value: number | string;
  hint?: string;
  icon: ReactNode;
  tone?: "default" | "alert";
  children?: ReactNode;
}

export function StatCard({ label, value, hint, icon, tone = "default", children }: StatCardProps) {
  return (
    <Card>
      <CardContent className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight tabular-nums">{value}</p>
          {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
        </div>
        <div className="flex flex-col items-end gap-3">
          <span
            className={cn(
              "flex size-9 items-center justify-center rounded-lg",
              tone === "alert" ? "bg-coral/15 text-coral-ink" : "bg-accent text-primary",
            )}
          >
            {icon}
          </span>
          {children}
        </div>
      </CardContent>
    </Card>
  );
}
