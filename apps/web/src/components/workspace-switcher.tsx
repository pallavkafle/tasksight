"use client";

import { useAuth } from "@/lib/auth-context";
import { Select } from "@/components/ui/select";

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
      <Select
        ariaLabel="Workspace"
        value={workspaceId}
        onValueChange={selectWorkspace}
        options={workspaces.map((w) => ({ value: w.id, label: w.name }))}
        tone={tone}
        className="w-full font-medium"
      />
    </div>
  );
}
