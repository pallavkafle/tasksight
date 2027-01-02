import { Schema, model } from "mongoose";
import { RESTORE_DAYS } from "@tasksight/shared";

// Deleted tasks live here and not in the task collection, so no task query can show one by mistake.
// Written only by applyTaskEdits. MongoDB removes them when they can no longer be restored.
const deletedTaskSchema = new Schema({
  // The id of the task, so that a restored task keeps its links.
  _id: { type: Schema.Types.ObjectId, required: true },
  workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
  title: { type: String, required: true },
  deletedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  deletedAt: { type: Date, required: true },
  task: { type: Schema.Types.Mixed, required: true },
});

deletedTaskSchema.index({ workspaceId: 1, deletedAt: -1 });
deletedTaskSchema.index({ deletedAt: 1 }, { expireAfterSeconds: RESTORE_DAYS * 24 * 60 * 60 });

export const DeletedTask = model("DeletedTask", deletedTaskSchema);
