import type { ReactNode } from "react";
import { cn } from "cn";

interface PageShellProps {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  width?: "default" | "narrow";
  className?: string;
  children: ReactNode;
}

/** One page frame for every screen: same max width, H1 size and vertical rhythm. */
export function PageShell({
  title,
  description,
  actions,
  width = "default",
  className,
  children,
}: PageShellProps) {
  return (
    <div
      className={cn(
        "mx-auto flex w-full flex-col gap-4",
        width === "narrow" ? "max-w-3xl" : "max-w-6xl",
        className,
      )}
    >
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  );
}
