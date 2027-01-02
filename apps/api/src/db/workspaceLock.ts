import mongoose, { type ClientSession } from "mongoose";
import { AppError } from "../errors/AppError";
import { Workspace } from "../models/Workspace";

/**
 * Runs membership and task changes for one workspace one after another, each in a transaction.
 *
 * Every caller writes the same workspace record first, so two changes at the same moment conflict.
 * MongoDB then repeats one of them, which reads everything again. `fn` can run more than once: give
 * every query the session, and do nothing in it that a transaction cannot undo.
 */
export async function withWorkspaceLock<T>(
  workspaceId: string,
  fn: (session: ClientSession) => Promise<T>,
): Promise<T> {
  return mongoose.connection.transaction(async (session) => {
    const { matchedCount } = await Workspace.updateOne(
      { _id: workspaceId },
      { $inc: { membershipVersion: 1 } },
      { session },
    );
    if (matchedCount === 0) throw new AppError("NOT_FOUND", "Workspace not found");
    return fn(session);
  });
}
