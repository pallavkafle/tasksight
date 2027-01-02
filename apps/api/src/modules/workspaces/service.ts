import mongoose, { type ClientSession } from "mongoose";
import type { CreateWorkspaceInput, WorkspaceRole } from "@tasksight/shared";
import { withWorkspaceLock } from "../../db/workspaceLock";
import { AppError } from "../../errors/AppError";
import { Workspace, type WorkspaceDoc } from "../../models/Workspace";
import { WorkspaceMember } from "../../models/WorkspaceMember";
import { applyTaskEdits } from "../changes/applyTaskEdits";
import { RagChunk } from "../../models/RagChunk";
import { Task } from "../../models/Task";
import { User } from "../../models/User";
import { WorkspaceInvite } from "../../models/WorkspaceInvite";

export interface WorkspaceResponse {
  id: string;
  name: string;
  ownerId: string;
  aiEnabled: boolean;
}

export interface MemberResponse {
  userId: string;
  role: WorkspaceRole;
  name: string;
  email: string;
}

export interface WorkspaceDetailResponse {
  workspace: WorkspaceResponse;
  members: MemberResponse[];
}

export function toWorkspace(w: WorkspaceDoc): WorkspaceResponse {
  return { id: w.id, name: w.name, ownerId: String(w.ownerId), aiEnabled: w.aiEnabled === true };
}

export async function listForUser(userId: string): Promise<WorkspaceResponse[]> {
  const memberships = await WorkspaceMember.find({ userId }).select("workspaceId");
  const ids = memberships.map((m) => m.workspaceId);
  if (ids.length === 0) return [];
  // $or instead of $in: sanitizeFilter wraps $in as $eq and breaks ObjectId cast.
  const workspaces = await Workspace.find({ $or: ids.map((id) => ({ _id: id })) }).sort({
    createdAt: -1,
  });
  return workspaces.map(toWorkspace);
}

/** Call inside a transaction, so that a workspace never exists without its owner. */
export async function createWithOwner(
  userId: string,
  name: string,
  session: ClientSession,
): Promise<WorkspaceDoc> {
  const workspace = new Workspace({ name, ownerId: userId });
  await workspace.save({ session });
  await WorkspaceMember.create([{ workspaceId: workspace._id, userId, role: "owner" }], {
    session,
  });
  return workspace;
}

export async function create(
  userId: string,
  input: CreateWorkspaceInput,
): Promise<WorkspaceResponse> {
  const workspace = await mongoose.connection.transaction((session) =>
    createWithOwner(userId, input.name, session),
  );
  return toWorkspace(workspace);
}

export async function getDetail(workspaceId: string): Promise<WorkspaceDetailResponse> {
  const workspace = await Workspace.findById(workspaceId);
  if (!workspace) throw new AppError("NOT_FOUND", "Workspace not found");
  const members = await WorkspaceMember.find({ workspaceId });
  const userIds = members.map((m) => String(m.userId));
  const users = userIds.length ? await User.find({ $or: userIds.map((id) => ({ _id: id })) }) : [];
  const userMap = new Map(users.map((u) => [u.id, u]));
  return {
    workspace: toWorkspace(workspace),
    members: members.map((m) => {
      const uid = String(m.userId);
      const u = userMap.get(uid);
      return {
        userId: uid,
        role: m.role as WorkspaceRole,
        name: u?.name ?? "",
        email: u?.email ?? "",
      };
    }),
  };
}

// The route checks the role first, but the person may lose it before the change starts.
export async function assertOwner(
  workspaceId: string,
  userId: string,
  session: ClientSession,
): Promise<void> {
  const actor = await WorkspaceMember.findOne({ workspaceId, userId }).session(session);
  if (!actor) throw new AppError("FORBIDDEN", "Not a member of this workspace");
  if (actor.role !== "owner") throw new AppError("FORBIDDEN", "Insufficient role");
}

/** Turning AI off also deletes the search data. Turning it on makes the worker build it again. */
export async function setAiEnabled(
  workspaceId: string,
  actorId: string,
  enabled: boolean,
): Promise<WorkspaceResponse> {
  const workspace = await withWorkspaceLock(workspaceId, async (session) => {
    await assertOwner(workspaceId, actorId, session);
    const before = await Workspace.findOneAndUpdate(
      { _id: workspaceId },
      { $set: { aiEnabled: enabled, aiChangedBy: actorId, aiChangedAt: new Date() } },
      { session },
    );
    if (enabled && before?.aiEnabled !== true) {
      // Clearing the lease makes a call that is still running leave its task marked as dirty.
      await Task.updateMany(
        { workspaceId },
        { $set: { embeddingStatus: "dirty", embeddingLeaseUntil: null } },
        { session, timestamps: false },
      );
    }
    return Workspace.findById(workspaceId).session(session);
  });
  if (!workspace) throw new AppError("NOT_FOUND", "Workspace not found");
  // After the switch is saved: a call that finishes later sees it and removes its own result.
  if (!enabled) await RagChunk.deleteMany({ workspaceId });
  return toWorkspace(workspace);
}

async function isLastOwner(workspaceId: string, session: ClientSession): Promise<boolean> {
  const owners = await WorkspaceMember.countDocuments({ workspaceId, role: "owner" }).session(
    session,
  );
  return owners <= 1;
}

// Links from someone who is no longer an owner must stop working.
async function revokeInvitesOf(
  workspaceId: string,
  createdBy: string,
  session: ClientSession,
): Promise<void> {
  await WorkspaceInvite.updateMany(
    { workspaceId, createdBy, usedAt: null, revokedAt: null },
    { $set: { revokedAt: new Date() } },
    { session },
  );
}

export async function changeRole(
  workspaceId: string,
  actorId: string,
  targetUserId: string,
  role: WorkspaceRole,
): Promise<void> {
  await withWorkspaceLock(workspaceId, async (session) => {
    await assertOwner(workspaceId, actorId, session);
    const target = await WorkspaceMember.findOne({ workspaceId, userId: targetUserId }).session(
      session,
    );
    if (!target) throw new AppError("NOT_FOUND", "Member not found");
    if (target.role === "owner" && role !== "owner" && (await isLastOwner(workspaceId, session))) {
      throw new AppError("FORBIDDEN", "Cannot demote the last owner");
    }
    target.role = role;
    await target.save({ session });
    if (role !== "owner") await revokeInvitesOf(workspaceId, targetUserId, session);
  });
}

// Members can remove themselves (leave). Only an owner can remove someone else.
export async function removeMember(
  workspaceId: string,
  actorId: string,
  targetUserId: string,
): Promise<void> {
  await withWorkspaceLock(workspaceId, async (session) => {
    if (actorId !== targetUserId) await assertOwner(workspaceId, actorId, session);
    const target = await WorkspaceMember.findOne({ workspaceId, userId: targetUserId }).session(
      session,
    );
    if (!target) throw new AppError("NOT_FOUND", "Member not found");
    if (target.role === "owner" && (await isLastOwner(workspaceId, session))) {
      throw new AppError("FORBIDDEN", "Cannot remove the last owner");
    }
    await WorkspaceMember.deleteOne({ _id: target._id }, { session });
    await revokeInvitesOf(workspaceId, targetUserId, session);
    // Unassign tasks that pointed at the removed member so nothing dangles.
    const assigned = await Task.find({ workspaceId, assigneeId: targetUserId })
      .select("_id")
      .session(session);
    await applyTaskEdits(
      workspaceId,
      { actorId, source: "membership" },
      assigned.map((task) => ({
        action: "update",
        taskId: task.id as string,
        values: { assigneeId: null },
      })),
      session,
    );
  });
}
