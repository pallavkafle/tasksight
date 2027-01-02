import { AI_CONSENT_VERSION, type User, type Workspace } from "@tasksight/shared";
import { ApiError } from "./api";

/** Whether AI features can be used here. The API checks the same two permissions. */
export type AiAccess = "ready" | "workspace-off" | "not-agreed";

export function aiAccess(
  workspace: Pick<Workspace, "aiEnabled"> | undefined,
  user: Pick<User, "aiConsentVersion"> | null,
): AiAccess {
  if (!workspace?.aiEnabled) return "workspace-off";
  return user?.aiConsentVersion === AI_CONSENT_VERSION ? "ready" : "not-agreed";
}

/** Which permission the API missed, for example because an owner has just turned AI off. */
export function aiRefusal(err: unknown): Exclude<AiAccess, "ready"> | null {
  if (!(err instanceof ApiError)) return null;
  const paths = (err.details ?? []).map((detail) => detail.path);
  if (paths.includes("ai.workspace")) return "workspace-off";
  if (paths.includes("ai.consent")) return "not-agreed";
  return null;
}
