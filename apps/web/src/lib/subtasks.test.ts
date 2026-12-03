import { describe, expect, it } from "vitest";
import type { Subtask } from "@tasksight/shared";
import { mergeSubtasks } from "./subtasks";

describe("mergeSubtasks", () => {
  it("trims additions and drops blank or case-insensitive duplicates", () => {
    const existing: Subtask[] = [{ title: "Plan", done: true }];

    expect(mergeSubtasks(existing, ["  Plan ", "  Draft notes  ", "", "draft NOTES"], 30)).toEqual([
      { title: "Plan", done: true },
      { title: "Draft notes", done: false },
    ]);
  });

  it("never exceeds the requested maximum", () => {
    const existing = Array.from({ length: 29 }, (_, index) => ({
      title: `Existing ${index + 1}`,
      done: index === 0,
    }));

    const result = mergeSubtasks(existing, ["One more", "Too many"], 30);

    expect(result).toHaveLength(30);
    expect(result[29]).toEqual({ title: "One more", done: false });
  });

  it("preserves existing order and done flags", () => {
    const existing: Subtask[] = [
      { title: "First", done: true },
      { title: "Second", done: false },
    ];

    expect(mergeSubtasks(existing, ["Third"], 30).slice(0, 2)).toEqual(existing);
  });

  it("adds nothing when the existing list is full", () => {
    const existing = Array.from({ length: 30 }, (_, index) => ({
      title: `Existing ${index + 1}`,
      done: index % 2 === 0,
    }));

    expect(mergeSubtasks(existing, ["New task"], 30)).toEqual(existing);
  });
});
