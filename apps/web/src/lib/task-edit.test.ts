import { describe, expect, it } from "vitest";
import type { Task } from "@tasksight/shared";
import { changedValues, rebaseValues, taskValues } from "./task-edit";

const task: Task = {
  id: "t1",
  workspaceId: "w1",
  title: "Plan",
  description: "",
  status: "todo",
  priority: "medium",
  dueDate: "2027-02-01T00:00:00.000Z",
  labels: ["a"],
  assigneeId: null,
  subtasks: [{ title: "One", done: false }],
  createdBy: "u1",
  version: 3,
  embeddingStatus: "clean",
  completedAt: null,
  createdAt: "2027-01-01T00:00:00.000Z",
  updatedAt: "2027-01-01T00:00:00.000Z",
};
const base = taskValues(task);

describe("changedValues", () => {
  it("is empty when nothing was edited", () => {
    const copy = { ...base, labels: ["a"], subtasks: [{ title: "One", done: false }] };
    expect(changedValues(base, copy)).toEqual({});
  });

  it("does not count the same day at another time as a new due date", () => {
    expect(changedValues(base, { ...base, dueDate: "2027-02-01T12:00:00.000Z" })).toEqual({});
  });

  it("keeps only the edited fields, also when one is cleared", () => {
    const edited = { ...base, title: "Plan B", dueDate: null, labels: [] };
    expect(changedValues(base, edited)).toEqual({ title: "Plan B", dueDate: null, labels: [] });
  });
});

describe("rebaseValues", () => {
  it("puts the person's edits on top of the latest version", () => {
    const mine = { ...base, title: "My title" };
    const latest = { ...base, title: "Their title", priority: "high" as const, labels: ["b"] };
    expect(rebaseValues(base, mine, latest)).toEqual({ ...latest, title: "My title" });
  });
});
