import { AI_CONSENT_VERSION } from "@tasksight/shared";
import { User } from "../../src/models/User";
import { Workspace } from "../../src/models/Workspace";

/** Turns AI on for a workspace and lets one person use it, without going through the API. */
export async function allowAi(workspaceId: string, userId: string): Promise<void> {
  await Workspace.updateOne({ _id: workspaceId }, { $set: { aiEnabled: true } });
  await User.updateOne(
    { _id: userId },
    { $set: { aiConsent: { version: AI_CONSENT_VERSION, acceptedAt: new Date() } } },
  );
}
