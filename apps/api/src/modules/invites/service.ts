import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import type {
  CreateInviteInput,
  CreateInviteResponse,
  InvitePreview,
  Workspace as WorkspaceResponse,
  WorkspaceInvite as InviteResponse,
} from "@tasksight/shared";
import { withWorkspaceLock } from "../../db/workspaceLock";
import { AppError } from "../../errors/AppError";
import { User } from "../../models/User";
import { Workspace } from "../../models/Workspace";
import { WorkspaceInvite, type WorkspaceInviteDoc } from "../../models/WorkspaceInvite";
import { WorkspaceMember } from "../../models/WorkspaceMember";
import { assertOwner, toWorkspace } from "../workspaces/service";

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PENDING_INVITES = 20;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function pending() {
  return { usedAt: null, revokedAt: null, expiresAt: mongoose.trusted({ $gt: new Date() }) };
}

// The same answer for unknown, used, expired and revoked links, so it gives nothing away.
function invalidInvite(): AppError {
  return new AppError("NOT_FOUND", "This invite link is not valid any more. Ask for a new one.");
}

function toInvite(doc: WorkspaceInviteDoc): InviteResponse {
  return {
    id: doc.id,
    role: doc.role,
    label: doc.label ?? null,
    createdAt: doc.createdAt.toISOString(),
    expiresAt: doc.expiresAt.toISOString(),
  };
}

export async function createInvite(
  workspaceId: string,
  actorId: string,
  input: CreateInviteInput,
): Promise<CreateInviteResponse> {
  const token = randomBytes(32).toString("base64url");
  const invite = await withWorkspaceLock(workspaceId, async (session) => {
    await assertOwner(workspaceId, actorId, session);
    const count = await WorkspaceInvite.countDocuments({ workspaceId, ...pending() }).session(
      session,
    );
    if (count >= MAX_PENDING_INVITES) {
      throw new AppError(
        "CONFLICT",
        `A workspace can have ${MAX_PENDING_INVITES} open invite links. Revoke one first.`,
      );
    }
    const doc = new WorkspaceInvite({
      workspaceId,
      tokenHash: hashToken(token),
      role: input.role,
      label: input.label || null,
      createdBy: actorId,
      expiresAt: new Date(Date.now() + INVITE_TTL_MS),
    });
    return doc.save({ session });
  });
  return { invite: toInvite(invite), token };
}

export async function listInvites(workspaceId: string): Promise<InviteResponse[]> {
  const invites = await WorkspaceInvite.find({ workspaceId, ...pending() }).sort({ createdAt: -1 });
  return invites.map(toInvite);
}

export async function revokeInvite(workspaceId: string, inviteId: string): Promise<void> {
  const { matchedCount } = await WorkspaceInvite.updateOne(
    { _id: inviteId, workspaceId, ...pending() },
    { $set: { revokedAt: new Date() } },
  );
  if (matchedCount === 0) throw new AppError("NOT_FOUND", "Invite not found");
}

export async function previewInvite(token: string): Promise<InvitePreview> {
  const invite = await WorkspaceInvite.findOne({ tokenHash: hashToken(token), ...pending() });
  if (!invite) throw invalidInvite();
  const [workspace, inviter] = await Promise.all([
    Workspace.findById(invite.workspaceId),
    User.findById(invite.createdBy),
  ]);
  if (!workspace || !inviter) throw invalidInvite();
  return {
    workspaceName: workspace.name,
    inviterName: inviter.name,
    role: invite.role,
    expiresAt: invite.expiresAt.toISOString(),
    aiEnabled: workspace.aiEnabled === true,
  };
}

export async function acceptInvite(token: string, userId: string): Promise<WorkspaceResponse> {
  const tokenHash = hashToken(token);
  const known = await WorkspaceInvite.findOne({ tokenHash });
  if (!known) throw invalidInvite();
  const workspaceId = String(known.workspaceId);

  // Using the link and creating the membership succeed or fail together.
  await withWorkspaceLock(workspaceId, async (session) => {
    const isMember = await WorkspaceMember.exists({ workspaceId, userId }).session(session);
    const invite = await WorkspaceInvite.findOneAndUpdate(
      { tokenHash, ...pending() },
      { $set: { usedBy: userId, usedAt: new Date() } },
      { session },
    );
    if (!invite) {
      // A double click or a lost reply: this person already joined with this link.
      if (
        isMember &&
        (await WorkspaceInvite.exists({ tokenHash, usedBy: userId }).session(session))
      ) {
        return;
      }
      throw invalidInvite();
    }
    if (isMember) throw new AppError("CONFLICT", "You are already a member of this workspace");
    await WorkspaceMember.create([{ workspaceId, userId, role: invite.role }], { session });
  });

  const workspace = await Workspace.findById(workspaceId);
  if (!workspace) throw invalidInvite();
  return toWorkspace(workspace);
}
