import { Schema, model } from "mongoose";
import { TASK_CHANGE_ACTIONS, TASK_CHANGE_FIELDS, TASK_CHANGE_SOURCES } from "@tasksight/shared";

const KEEP_DAYS = 180;

const fieldChangeSchema = new Schema(
  {
    field: { type: String, enum: TASK_CHANGE_FIELDS, required: true },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
  },
  { _id: false },
);

// Written only by applyTaskEdits, in the same transaction as the task itself.
const taskChangeSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    taskId: { type: Schema.Types.ObjectId, ref: "Task", required: true },
    // The order of changes in the workspace. Times can be equal or out of order, this cannot.
    seq: { type: Number, required: true },
    // The task version that this change produced.
    version: { type: Number, required: true },
    action: { type: String, enum: TASK_CHANGE_ACTIONS, required: true },
    source: { type: String, enum: TASK_CHANGE_SOURCES, required: true },
    actorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    proposalId: { type: Schema.Types.ObjectId, ref: "AgentProposal", default: null },
    taskTitle: { type: String, required: true },
    fields: { type: [fieldChangeSchema], required: true },
    // The change that this one took back.
    undoOf: { type: Schema.Types.ObjectId, ref: "TaskChange", default: null },
    // Set while the task is deleted, so that its old contents go when it can no longer be restored.
    purgeAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

taskChangeSchema.index({ workspaceId: 1, seq: 1 }, { unique: true });
taskChangeSchema.index({ taskId: 1, version: 1 }, { unique: true });
taskChangeSchema.index({ createdAt: 1 }, { expireAfterSeconds: KEEP_DAYS * 24 * 60 * 60 });

taskChangeSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });
taskChangeSchema.index({ proposalId: 1 });

export const TaskChange = model("TaskChange", taskChangeSchema);
