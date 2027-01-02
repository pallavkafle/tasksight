import type {
  Subtask,
  TaskChange,
  TaskFieldChange,
  TaskPriority,
  TaskStatus,
} from "@tasksight/shared";
import { PRIORITY_LABELS, STATUS_LABELS } from "./task-labels";

type Value = TaskFieldChange["before"];

const NAMES: Record<TaskFieldChange["field"], string> = {
  title: "Title",
  description: "Description",
  status: "Status",
  priority: "Priority",
  dueDate: "Due date",
  labels: "Labels",
  assigneeId: "Assignee",
  subtasks: "Subtasks",
};

// The form keeps the picked day as the UTC day, so it is read back in UTC.
const day = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

/** A field value in the words of the form. */
export function describeValue(
  field: TaskFieldChange["field"],
  value: Value,
  names: Map<string, string>,
): string {
  if (Array.isArray(value)) {
    const items = value.map((item) =>
      typeof item === "string" ? item : `${item.title}${item.done ? " (done)" : ""}`,
    );
    return items.join(", ") || "none";
  }
  if (value === null || value === "") return "none";
  if (field === "status") return STATUS_LABELS[value as TaskStatus] ?? value;
  if (field === "priority") return PRIORITY_LABELS[value as TaskPriority] ?? value;
  if (field === "dueDate") return day.format(new Date(value));
  if (field === "assigneeId") return names.get(value) ?? "Former member";
  return value;
}

function describeSubtasks(before: Subtask[], after: Subtask[]): string[] {
  const left = [...before];
  const lines: string[] = [];
  for (const subtask of after) {
    const i = left.findIndex(({ title }) => title === subtask.title);
    if (i === -1) {
      lines.push(`Subtask added: ${subtask.title}`);
      continue;
    }
    const [old] = left.splice(i, 1);
    if (old!.done !== subtask.done) {
      lines.push(`Subtask ${subtask.done ? "finished" : "reopened"}: ${subtask.title}`);
    }
  }
  lines.push(...left.map(({ title }) => `Subtask removed: ${title}`));
  return lines.length > 0 ? lines : ["Subtasks edited"];
}

/** Undo takes back an edit, once. `loaded` holds the history entries on the page, newest first. */
export function canUndo(change: TaskChange, loaded: TaskChange[]): boolean {
  return (
    change.action === "updated" &&
    change.source !== "membership" &&
    !loaded.some(({ undoOf }) => undoOf === change.id)
  );
}

function summarize({ action, source, undoOf }: TaskChange): string {
  if (action !== "updated") return `${action} this task`;
  if (undoOf) return "undid a change";
  return source === "ai" ? "approved an AI proposal" : "made changes";
}

/** One history entry in plain words. `names` holds the current members by user id. */
export function describeChange(
  change: TaskChange,
  names: Map<string, string>,
): { summary: string; lines: string[] } {
  if (change.source === "membership") {
    return { summary: "Unassigned because the assignee left the workspace", lines: [] };
  }
  const who = change.actor.name ?? "Someone";

  const lines = change.fields.flatMap(({ field, before, after }) => {
    if (field === "description") return ["Description edited"];
    if (field === "subtasks") return describeSubtasks(before as Subtask[], after as Subtask[]);
    return [
      `${NAMES[field]}: ${describeValue(field, before, names)} → ${describeValue(field, after, names)}`,
    ];
  });
  return { summary: `${who} ${summarize(change)}`, lines };
}
