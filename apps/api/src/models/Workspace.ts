import { Schema, model, type HydratedDocument, type InferSchemaType } from "mongoose";

const workspaceSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    // Who created the workspace. Permissions come from WorkspaceMember, never from this field.
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    // Raised by every membership and task change so that two at once conflict (see workspaceLock.ts).
    membershipVersion: { type: Number, default: 0 },
    // The number of the last task change (see TaskChange.seq).
    changeSeq: { type: Number, default: 0 },
    // Only an owner can turn this on. Older workspaces have no value, which also means off.
    aiEnabled: { type: Boolean, default: false },
    aiChangedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    aiChangedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, unknown>) {
        ret.id = String(ret._id);
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  },
);

export type WorkspaceDoc = HydratedDocument<InferSchemaType<typeof workspaceSchema>>;
export const Workspace = model("Workspace", workspaceSchema);
