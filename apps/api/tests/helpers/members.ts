import type { WorkspaceRole } from "@tasksight/shared";
import { User } from "../../src/models/User";
import { WorkspaceMember } from "../../src/models/WorkspaceMember";

// Puts someone in a workspace directly. People join through an invite, which invites.test.ts covers.
export async function addMember(workspaceId: string, email: string, role: WorkspaceRole) {
  const user = await User.findOne({ email });
  if (!user) throw new Error("Test user not found");
  await WorkspaceMember.create({ workspaceId, userId: user._id, role });
}
