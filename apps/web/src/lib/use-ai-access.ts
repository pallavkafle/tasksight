"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AI_CONSENT_VERSION, meResponseSchema } from "@tasksight/shared";
import { aiAccess, aiRefusal } from "./ai-access";
import { ApiError, fetchApi } from "./api";
import { useAuth } from "./auth-context";
import { useWorkspaceDetail } from "./use-workspace-detail";

export function useAiAccess() {
  const { user, workspaces, workspaceId, updateUser } = useAuth();
  const { workspace: detail, role } = useWorkspaceDetail();
  const queryClient = useQueryClient();
  // The list is only read at sign-in. It fills the gap until the detail has loaded.
  const workspace = detail ?? workspaces.find((w) => w.id === workspaceId);

  /** Call this when an AI request fails, so the page shows a permission that was taken away. */
  function noteRefusal(err: unknown) {
    const refusal = aiRefusal(err);
    if (refusal === "workspace-off") {
      void queryClient.invalidateQueries({ queryKey: ["workspace", workspaceId] });
    }
    if (refusal === "not-agreed" && user) updateUser({ ...user, aiConsentVersion: null });
  }

  return {
    access: aiAccess(workspace, user),
    aiEnabled: workspace?.aiEnabled === true,
    hasAgreed: user?.aiConsentVersion === AI_CONSENT_VERSION,
    role,
    noteRefusal,
  };
}

/** Agrees to the AI notice, or takes the agreement back. */
export function useSetAiConsent() {
  const { updateUser } = useAuth();
  return useMutation({
    mutationFn: async (accepted: boolean) => {
      const raw = await fetchApi<unknown>("/auth/me/ai-consent", {
        method: "PUT",
        body: JSON.stringify({ accepted, version: AI_CONSENT_VERSION }),
      });
      const parsed = meResponseSchema.safeParse(raw);
      if (!parsed.success) throw new ApiError("INTERNAL", "Unexpected response from the server");
      updateUser(parsed.data.user);
    },
  });
}

/** Turns AI on or off for the current workspace. Owners only. */
export function useSetWorkspaceAi() {
  const { workspaceId } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) =>
      fetchApi<unknown>(`/workspaces/${workspaceId}/ai`, {
        method: "PATCH",
        body: JSON.stringify({ enabled }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["workspace", workspaceId] }),
  });
}
