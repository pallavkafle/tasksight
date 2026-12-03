import type { AgentApproveResponse } from "@tasksight/shared";

export type ApprovalDescription = {
  kind: "applied" | "partial" | "already";
  message: string;
};

export function describeApproval(result: AgentApproveResponse): ApprovalDescription {
  if (result.alreadyApproved) {
    return { kind: "already", message: "This proposal was already applied." };
  }

  if (result.staleActionIds.length > 0) {
    const count = result.staleActionIds.length;
    return {
      kind: "partial",
      message: `${count} ${count === 1 ? "change was" : "changes were"} skipped because the task changed.`,
    };
  }

  if (result.appliedActionIds.length > 0) {
    const count = result.appliedActionIds.length;
    return {
      kind: "applied",
      message: `${count} ${count === 1 ? "change was" : "changes were"} applied.`,
    };
  }

  return { kind: "partial", message: "No changes were applied." };
}
