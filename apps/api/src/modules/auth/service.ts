import mongoose from "mongoose";
import {
  AI_CONSENT_VERSION,
  type AuthResponse,
  type ChangePasswordInput,
  type LoginInput,
  type RegisterInput,
  type SetAiConsentInput,
  type User as UserResponse,
} from "@tasksight/shared";
import { AppError } from "../../errors/AppError";
import { User, type UserDoc } from "../../models/User";
import { createWithOwner } from "../workspaces/service";
import { hashPassword, verifyPassword } from "./argon";
import {
  endOldestSessions,
  endOtherSessions,
  endSession,
  refreshSession,
  startSession,
  type RefreshCookie,
  type StartedSession,
} from "./sessions";
import { signAccessToken } from "./tokens";

export interface AuthResult {
  body: AuthResponse;
  refreshCookie: RefreshCookie;
}

// A hash of a random password nobody knows, made with the settings in argon.ts. Checking it for an
// unknown email takes as long as a real check, so the response time does not reveal accounts.
const UNKNOWN_USER_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$EdJpcRbxwgcm8oGG2nwGAg$QysCT83FdITl+TCqMkIwTaHnkV1GBeoc8aIH5+Fqcrk";

export function toUser(doc: UserDoc): UserResponse {
  return {
    id: doc.id,
    name: doc.name,
    email: doc.email,
    aiConsentVersion: doc.aiConsent?.version ?? null,
  };
}

async function authResult(doc: UserDoc, session: StartedSession): Promise<AuthResult> {
  const accessToken = await signAccessToken(doc.id, session.sid);
  return { body: { accessToken, user: toUser(doc) }, refreshCookie: session.cookie };
}

export async function register(
  input: RegisterInput,
  userAgent: string | undefined,
): Promise<AuthResult> {
  const existing = await User.findOne({ email: input.email });
  if (existing) throw new AppError("CONFLICT", "Email already registered");

  const { name, email } = input;
  const passwordHash = await hashPassword(input.password);

  try {
    // One transaction, so a failure never leaves an account without its workspace.
    const { user, session } = await mongoose.connection.transaction(async (dbSession) => {
      const user = new User({ name, email, passwordHash });
      await user.save({ session: dbSession });
      await createWithOwner(user.id, "My Workspace", dbSession);
      return { user, session: await startSession(user.id, userAgent, dbSession) };
    });
    return await authResult(user, session);
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      throw new AppError("CONFLICT", "Email already registered");
    }
    throw err;
  }
}

export async function login(input: LoginInput, userAgent: string | undefined): Promise<AuthResult> {
  const doc = await User.findOne({ email: input.email }).select("+passwordHash");
  const ok = await verifyPassword(doc?.passwordHash ?? UNKNOWN_USER_HASH, input.password);
  if (!doc || !ok) throw new AppError("UNAUTHORIZED", "Invalid credentials");

  const session = await startSession(doc.id, userAgent);
  // The password may have changed since it was checked. changePassword saves the new one before it
  // ends the sessions, so a sign-in with the old one is caught either here or there.
  if (!(await User.exists({ _id: doc._id, passwordHash: doc.passwordHash }))) {
    await endSession(session.cookie.value);
    throw new AppError("UNAUTHORIZED", "Invalid credentials");
  }
  await endOldestSessions(doc.id);
  return authResult(doc, session);
}

/** Keeps the session that made the change and ends all the others. */
export async function changePassword(
  userId: string,
  currentSid: string,
  input: ChangePasswordInput,
): Promise<void> {
  const doc = await User.findById(userId).select("+passwordHash");
  if (!doc || !(await verifyPassword(doc.passwordHash, input.currentPassword))) {
    throw new AppError("VALIDATION_ERROR", "Invalid request body", [
      { path: "currentPassword", message: "This is not your current password" },
    ]);
  }

  const passwordHash = await hashPassword(input.newPassword);
  const { modifiedCount } = await User.updateOne(
    { _id: userId, passwordHash: doc.passwordHash },
    { $set: { passwordHash } },
  );
  if (modifiedCount === 0) {
    throw new AppError("CONFLICT", "The password was just changed somewhere else");
  }
  await endOtherSessions(userId, currentSid);
}

export async function setAiConsent(
  userId: string,
  input: SetAiConsentInput,
): Promise<UserResponse> {
  if (input.accepted && input.version !== AI_CONSENT_VERSION) {
    throw new AppError("CONFLICT", "The AI notice has changed. Reload the page and read it again.");
  }
  const aiConsent = input.accepted ? { version: AI_CONSENT_VERSION, acceptedAt: new Date() } : null;
  const doc = await User.findByIdAndUpdate(
    userId,
    { $set: { aiConsent } },
    { returnDocument: "after" },
  );
  if (!doc) throw new AppError("UNAUTHORIZED", "User no longer exists");
  return toUser(doc);
}

export async function refresh(rawFromCookie: string): Promise<AuthResult> {
  const session = await refreshSession(rawFromCookie);
  const doc = await User.findById(session.userId);
  if (!doc) throw new AppError("UNAUTHORIZED", "User no longer exists");
  return authResult(doc, session);
}
