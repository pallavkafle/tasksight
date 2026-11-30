import { Schema, model, type HydratedDocument, type InferSchemaType } from "mongoose";
import { AGENT_ACTION_TOOLS, SUBTASK_MAX } from "@tasksight/shared";

const subtaskSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    done: { type: Boolean, required: true, default: false },
  },
  { _id: false },
);

const actionSchema = new Schema(
  {
    id: { type: String, required: true },
    taskId: { type: Schema.Types.ObjectId, required: true },
    tool: { type: String, enum: AGENT_ACTION_TOOLS, required: true },
    description: { type: String, required: true, maxlength: 300 },
    taskTitle: { type: String, required: true, maxlength: 200 },
    before: { type: String, required: true },
    after: { type: String, required: true },
    subtasks: {
      type: [subtaskSchema],
      default: undefined,
      validate: {
        validator: (value: unknown[]) => !value || value.length <= SUBTASK_MAX,
        message: `Maximum ${SUBTASK_MAX} subtasks`,
      },
    },
    dueDate: { type: Date, default: undefined },
  },
  { _id: false, strict: true },
);

const targetVersionSchema = new Schema(
  {
    taskId: { type: Schema.Types.ObjectId, required: true },
    version: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const snapshotSchema = new Schema(
  {
    taskId: { type: Schema.Types.ObjectId, required: true },
    version: { type: Number, required: true, min: 0 },
    title: { type: String, required: true },
    dueDate: { type: Date, default: null },
    subtasks: { type: [subtaskSchema], required: true },
  },
  { _id: false },
);

const agentProposalSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    actions: { type: [actionSchema], required: true },
    targetVersions: { type: [targetVersionSchema], required: true },
    expiresAt: { type: Date, required: true },
    idempotencyKey: { type: String, required: true, unique: true },
    status: { type: String, enum: ["pending", "approved", "expired"], default: "pending" },
    snapshot: { type: [snapshotSchema], required: true },
    appliedActionIds: { type: [String], default: [] },
    staleActionIds: { type: [String], default: [] },
  },
  { timestamps: true },
);

agentProposalSchema.index({ workspaceId: 1, createdAt: -1 });

export type AgentProposalDoc = HydratedDocument<InferSchemaType<typeof agentProposalSchema>>;
export const AgentProposal = model("AgentProposal", agentProposalSchema);
