import { describe, expect, it } from "vitest";
import { describeApproval } from "./agent-approval";

describe("describeApproval", () => {
  it("describes applied changes", () => {
    expect(
      describeApproval({
        alreadyApproved: false,
        appliedActionIds: ["action-1"],
        staleActionIds: [],
      }),
    ).toEqual({ kind: "applied", message: "1 change was applied." });
  });

  it("counts changes skipped because the task changed", () => {
    expect(
      describeApproval({
        alreadyApproved: false,
        appliedActionIds: ["action-1"],
        staleActionIds: ["action-2", "action-3"],
      }),
    ).toEqual({
      kind: "partial",
      message: "2 changes were skipped because the task changed.",
    });
  });

  it("describes an approval that was already applied", () => {
    expect(describeApproval({ alreadyApproved: true })).toEqual({
      kind: "already",
      message: "This proposal was already applied.",
    });
  });

  it("does not describe an empty applied list as success", () => {
    expect(
      describeApproval({
        alreadyApproved: false,
        appliedActionIds: [],
        staleActionIds: [],
      }),
    ).toEqual({ kind: "partial", message: "No changes were applied." });
  });
});
