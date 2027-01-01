import { Schema, model, type HydratedDocument, type InferSchemaType } from "mongoose";
import { INVITE_ROLES } from "@tasksight/shared";

const KEEP_AFTER_EXPIRY_SECONDS = 30 * 24 * 60 * 60;

const workspaceInviteSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    // SHA-256 of the token. The token itself is never stored.
    tokenHash: { type: String, required: true, unique: true },
    role: { type: String, enum: INVITE_ROLES, required: true },
    label: { type: String, default: null, maxlength: 60 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    expiresAt: { type: Date, required: true },
    usedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    usedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

workspaceInviteSchema.index({ workspaceId: 1, createdAt: -1 });
workspaceInviteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: KEEP_AFTER_EXPIRY_SECONDS });

export type WorkspaceInviteDoc = HydratedDocument<InferSchemaType<typeof workspaceInviteSchema>>;
export const WorkspaceInvite = model("WorkspaceInvite", workspaceInviteSchema);
