"use client";

import { cn } from "cn";
import { useAuth } from "@/lib/auth-context";
import { selectClass } from "@/components/ui/select-class";

export function WorkspaceSwitcher({ className }: { className?: string }) {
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
        className={cn(selectClass, "h-10 w-full min-w-0 border-transparent font-medium")}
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
