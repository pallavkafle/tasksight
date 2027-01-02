import { TASK_CHANGE_FIELDS, type Task, type TaskChangeField } from "@tasksight/shared";

/** The part of a task that the form edits. */
export type TaskValues = Pick<Task, TaskChangeField>;

export function taskValues(task: Task): TaskValues {
  const { title, description, status, priority, dueDate, labels, assigneeId, subtasks } = task;
  return { title, description, status, priority, dueDate, labels, assigneeId, subtasks };
}

function isSame(field: TaskChangeField, a: TaskValues, b: TaskValues): boolean {
  // The form picks a day. The time that is stored with it has no meaning.
  if (field === "dueDate") return a.dueDate?.slice(0, 10) === b.dueDate?.slice(0, 10);
  return JSON.stringify(a[field]) === JSON.stringify(b[field]);
}

/** Only what the person edited, so that saving does not touch the other fields. */
export function changedValues(base: TaskValues, edited: TaskValues): Partial<TaskValues> {
  const changed = TASK_CHANGE_FIELDS.filter((field) => !isSame(field, base, edited));
  return Object.fromEntries(changed.map((field) => [field, edited[field]]));
}

/** The latest task with the person's own edits on top. */
export function rebaseValues(base: TaskValues, edited: TaskValues, latest: TaskValues): TaskValues {
  return { ...latest, ...changedValues(base, edited) };
}
