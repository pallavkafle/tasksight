import mongoose from "mongoose";
import type {
  AuthResponse,
  LoginInput,
  RegisterInput,
  User as UserResponse,
} from "@tasksight/shared";
import { AppError } from "../../errors/AppError";
import { User, type UserDoc } from "../../models/User";
import { createWithOwner } from "../workspaces/service";
import { hashPassword, verifyPassword } from "./argon";
import {
  endOldestSessions,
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

function toUser(doc: UserDoc): UserResponse {
  return { id: doc.id, name: doc.name, email: doc.email };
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
  await endOldestSessions(doc.id);
  return authResult(doc, session);
}

export async function refresh(rawFromCookie: string): Promise<AuthResult> {
  const session = await refreshSession(rawFromCookie);
  const doc = await User.findById(session.userId);
  if (!doc) throw new AppError("UNAUTHORIZED", "User no longer exists");
  return authResult(doc, session);
}
