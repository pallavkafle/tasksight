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

/** Compact stat: icon tile, number and label on one row (~60px tall). */
export function StatCard({ label, value, hint, icon, tone = "default", children }: StatCardProps) {
  return (
    <Card size="sm">
      <CardContent className="flex items-center gap-3">
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-lg",
            tone === "alert" ? "bg-coral text-coral-foreground" : "bg-primary/10 text-primary",
          )}
        >
          {icon}
        </span>
        <div className="min-w-0">
          <p className="text-xl leading-none font-semibold tabular-nums">{value}</p>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {label}
            {hint ? ` · ${hint}` : ""}
          </p>
        </div>
        {children && <div className="ml-auto shrink-0">{children}</div>}
      </CardContent>
    </Card>
  );
}
