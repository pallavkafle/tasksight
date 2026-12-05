"use client";

import { cn } from "cn";
import { useAuth } from "@/lib/auth-context";
import { selectClass } from "@/components/ui/select-class";

/** `tone="sidebar"` is for the teal sidebar; default is for light surfaces. */
export function WorkspaceSwitcher({
  className,
  tone = "default",
}: {
  className?: string;
  tone?: "default" | "sidebar";
}) {
  const { workspaces, workspaceId, selectWorkspace } = useAuth();

  if (workspaces.length === 0) return null;

  return (
    <div className={className}>
      <label htmlFor="workspace-switcher" className="sr-only">
        Workspace
      </label>
      <select
        id="workspace-switcher"
        value={workspaceId ?? ""}
        onChange={(e) => selectWorkspace(e.target.value)}
        className={cn(
          selectClass,
          "w-full min-w-0 font-medium",
          tone === "sidebar" &&
            "select-field-light border-white/15 bg-white/10 text-sidebar-foreground focus-visible:border-white/40 focus-visible:ring-white/20 [&>option]:bg-white [&>option]:text-[#0e1b1f]",
        )}
      >
        {workspaces.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </select>
    </div>
  );
}
