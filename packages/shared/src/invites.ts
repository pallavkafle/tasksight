import { z } from "zod";
import { workspaceSchema } from "./workspaces";

// A link never makes someone an owner. An owner can promote them after they join.
export const INVITE_ROLES = ["member", "viewer"] as const;
export const inviteRoleSchema = z.enum(INVITE_ROLES);
export type InviteRole = z.infer<typeof inviteRoleSchema>;

export const createInviteSchema = z.object({
  role: inviteRoleSchema,
  // A note for the owner, such as "for Asha". The invited person never sees it.
  label: z.string().trim().max(60, "Use at most 60 characters").optional(),
});
export type CreateInviteInput = z.infer<typeof createInviteSchema>;

export const inviteTokenSchema = z.object({ token: z.string().min(1).max(200) });
export type InviteTokenInput = z.infer<typeof inviteTokenSchema>;

export const workspaceInviteSchema = z.object({
  id: z.string(),
  role: inviteRoleSchema,
  label: z.string().nullable(),
  createdAt: z.string(),
  expiresAt: z.string(),
});
export type WorkspaceInvite = z.infer<typeof workspaceInviteSchema>;

// The only response that contains the token. The server keeps a hash and cannot show it again.
export const createInviteResponseSchema = z.object({
  invite: workspaceInviteSchema,
  token: z.string(),
});
export type CreateInviteResponse = z.infer<typeof createInviteResponseSchema>;

export const inviteListSchema = z.object({ invites: z.array(workspaceInviteSchema) });
export type InviteList = z.infer<typeof inviteListSchema>;

export const invitePreviewSchema = z.object({
  workspaceName: z.string(),
  inviterName: z.string(),
  role: inviteRoleSchema,
  expiresAt: z.string(),
  // Whether tasks in this workspace are sent to the AI provider.
  aiEnabled: z.boolean(),
});
export type InvitePreview = z.infer<typeof invitePreviewSchema>;

export const acceptInviteResponseSchema = z.object({ workspace: workspaceSchema });
export type AcceptInviteResponse = z.infer<typeof acceptInviteResponseSchema>;
