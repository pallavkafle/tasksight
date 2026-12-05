"use client";

import { useEffect, useState } from "react";
import { TASK_PRIORITIES, taskPrioritySchema, type WorkspaceMember } from "@tasksight/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { EMPTY_FILTERS, type TaskFilters } from "@/lib/tasks-api";

const ALL = "all";

const PRIORITY_OPTIONS = [
  { value: ALL, label: "All priorities" },
  ...TASK_PRIORITIES.map((p) => ({ value: p, label: p.charAt(0).toUpperCase() + p.slice(1) })),
];

interface BoardFiltersProps {
  value: TaskFilters;
  onChange: (next: TaskFilters) => void;
  members: WorkspaceMember[];
}

export function BoardFilters({ value, onChange, members }: BoardFiltersProps) {
  const [labelText, setLabelText] = useState(value.label);

  useEffect(() => {
    const timer = setTimeout(() => {
      const next = labelText.trim();
      if (next !== value.label) onChange({ ...value, label: next });
    }, 300);
    return () => clearTimeout(timer);
  }, [labelText, value, onChange]);

  const active = Boolean(value.priority || value.assigneeId || value.label);
  const assigneeOptions = [
    { value: ALL, label: "All assignees" },
    ...members.map((m) => ({ value: m.userId, label: m.name })),
  ];

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        ariaLabel="Filter by priority"
        className="w-36"
        value={value.priority || ALL}
        options={PRIORITY_OPTIONS}
        onValueChange={(v) => {
          const r = taskPrioritySchema.safeParse(v);
          onChange({ ...value, priority: r.success ? r.data : "" });
        }}
      />

      <Select
        ariaLabel="Filter by assignee"
        className="w-40"
        value={value.assigneeId || ALL}
        options={assigneeOptions}
        onValueChange={(v) => onChange({ ...value, assigneeId: v === ALL ? "" : v })}
      />

      <Input
        aria-label="Filter by label"
        placeholder="Label"
        className="w-40"
        value={labelText}
        onChange={(e) => setLabelText(e.target.value)}
      />

      {active && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            setLabelText("");
            onChange(EMPTY_FILTERS);
          }}
        >
          Clear filters
        </Button>
      )}
    </div>
  );
}
