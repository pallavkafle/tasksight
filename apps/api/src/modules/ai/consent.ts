import { isObjectIdOrHexString } from "mongoose";
import { AI_CONSENT_VERSION, type WorkspaceRole } from "@tasksight/shared";
import { AppError } from "../../errors/AppError";
import { User } from "../../models/User";
import { Workspace } from "../../models/Workspace";
import { WorkspaceMember } from "../../models/WorkspaceMember";

/**
 * Every route that sends something to the AI provider calls this first. The person must belong to
 * the workspace, an owner must have turned AI on there, and the person must have agreed to the
 * current notice. The web app reads `details[0].path` to explain which one is missing.
 */
export async function assertAiAllowed(
  userId: string,
  workspaceId: string,
  roles: readonly WorkspaceRole[],
): Promise<void> {
  const member = isObjectIdOrHexString(workspaceId)
    ? await WorkspaceMember.findOne({ workspaceId, userId })
    : null;
  if (!member) throw new AppError("FORBIDDEN", "Not a member of this workspace");
  if (!roles.includes(member.role)) throw new AppError("FORBIDDEN", "Insufficient role");

  if (!(await isAiEnabled(workspaceId))) {
    const message = "AI is turned off in this workspace";
    throw new AppError("FORBIDDEN", message, [{ path: "ai.workspace", message }]);
  }
  if (!(await User.exists({ _id: userId, "aiConsent.version": AI_CONSENT_VERSION }))) {
    const message = "Agree to the AI notice before using AI features";
    throw new AppError("FORBIDDEN", message, [{ path: "ai.consent", message }]);
  }
}

export async function isAiEnabled(workspaceId: string): Promise<boolean> {
  return (await Workspace.exists({ _id: workspaceId, aiEnabled: true })) !== null;
}
