import { describe, expect, it } from "vitest";
import type { TaskChange, TaskFieldChange } from "@tasksight/shared";
import { canUndo, describeChange, describeValue } from "./task-history";

const names = new Map([["u1", "Milan"]]);
const change = (fields: TaskFieldChange[], rest: Partial<TaskChange> = {}): TaskChange => ({
  id: "c1",
  action: "updated",
  source: "person",
  actor: { id: "u2", name: "Olivia" },
  version: 1,
  fields,
  undoOf: null,
  createdAt: "2027-01-02T10:00:00.000Z",
  ...rest,
});
const linesOf = (field: TaskFieldChange) => describeChange(change([field]), names).lines;

describe("describeValue", () => {
  it("writes subtasks and empty values as text", () => {
    const subtasks = [
      { title: "Book", done: true },
      { title: "Pack", done: false },
    ];
    expect(describeValue("subtasks", subtasks, names)).toBe("Book (done), Pack");
    expect(describeValue("subtasks", [], names)).toBe("none");
    expect(describeValue("description", "", names)).toBe("none");
  });
});

describe("describeChange", () => {
  it("says who did what", () => {
    expect(describeChange(change([], { action: "created" }), names).summary).toBe(
      "Olivia created this task",
    );
    expect(describeChange(change([]), names).summary).toBe("Olivia made changes");
    expect(describeChange(change([], { source: "ai" }), names).summary).toBe(
      "Olivia approved an AI proposal",
    );
    const gone = change([], { actor: { id: "u9", name: null } });
    expect(describeChange(gone, names).summary).toBe("Someone made changes");
    expect(describeChange(change([], { undoOf: "c0" }), names).summary).toBe(
      "Olivia undid a change",
    );
    expect(describeChange(change([], { action: "deleted" }), names).summary).toBe(
      "Olivia deleted this task",
    );
    expect(describeChange(change([], { action: "restored" }), names).summary).toBe(
      "Olivia restored this task",
    );
  });

  it("explains an assignee who left instead of listing a field", () => {
    const left = change([{ field: "assigneeId", before: "u9", after: null }], {
      source: "membership",
    });
    expect(describeChange(left, names)).toEqual({
      summary: "Unassigned because the assignee left the workspace",
      lines: [],
    });
  });

  it("shows both values in the words of the form", () => {
    expect(linesOf({ field: "title", before: "A", after: "B" })).toEqual(["Title: A → B"]);
    expect(linesOf({ field: "status", before: "todo", after: "in_progress" })).toEqual([
      "Status: To do → In progress",
    ]);
    expect(linesOf({ field: "priority", before: "low", after: "high" })).toEqual([
      "Priority: Low → High",
    ]);
    expect(linesOf({ field: "assigneeId", before: null, after: "u1" })).toEqual([
      "Assignee: none → Milan",
    ]);
    expect(linesOf({ field: "assigneeId", before: "u9", after: null })).toEqual([
      "Assignee: Former member → none",
    ]);
    expect(linesOf({ field: "labels", before: [], after: ["a", "b"] })).toEqual([
      "Labels: none → a, b",
    ]);
  });

  it("shows the due date as the day that was picked, in every time zone", () => {
    expect(
      linesOf({
        field: "dueDate",
        before: "2027-02-01T00:00:00.000Z",
        after: "2027-02-03T23:59:00.000Z",
      }),
    ).toEqual(["Due date: Feb 1, 2027 → Feb 3, 2027"]);
  });

  it("does not repeat a long description", () => {
    expect(linesOf({ field: "description", before: "x", after: "y".repeat(5000) })).toEqual([
      "Description edited",
    ]);
  });

  it("lists what happened to each subtask", () => {
    const before = [
      { title: "Keep", done: false },
      { title: "Finish", done: false },
      { title: "Reopen", done: true },
      { title: "Drop", done: false },
    ];
    const after = [
      { title: "Keep", done: false },
      { title: "Finish", done: true },
      { title: "Reopen", done: false },
      { title: "New", done: false },
    ];
    expect(linesOf({ field: "subtasks", before, after })).toEqual([
      "Subtask finished: Finish",
      "Subtask reopened: Reopen",
      "Subtask added: New",
      "Subtask removed: Drop",
    ]);
  });

  it("still says something when subtasks only moved", () => {
    const one = { title: "1", done: false };
    const two = { title: "2", done: false };
    expect(linesOf({ field: "subtasks", before: [one, two], after: [two, one] })).toEqual([
      "Subtasks edited",
    ]);
  });
});

describe("canUndo", () => {
  it("offers edits by people and by AI, and undos, but nothing else", () => {
    const all = (one: TaskChange) => canUndo(one, [one]);
    expect(all(change([]))).toBe(true);
    expect(all(change([], { source: "ai" }))).toBe(true);
    expect(all(change([], { undoOf: "c0" }))).toBe(true);
    expect(all(change([], { source: "membership" }))).toBe(false);
    for (const action of ["created", "deleted", "restored"] as const) {
      expect(all(change([], { action }))).toBe(false);
    }
  });

  it("does not offer a change that was already undone", () => {
    const first = change([]);
    const undo = change([], { id: "c2", undoOf: "c1" });
    expect(canUndo(first, [undo, first])).toBe(false);
    expect(canUndo(undo, [undo, first])).toBe(true);
  });
});
