import { createHash, createHmac, randomBytes } from "node:crypto";
import mongoose, { type ClientSession } from "mongoose";
import type { Session as SessionResponse } from "@tasksight/shared";
import { env } from "../../config/env";
import { AppError } from "../../errors/AppError";
import { Session } from "../../models/Session";
import { deviceName } from "./deviceName";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 10;
const MAX_RECENT = 5;
const COOKIE_PATTERN = /^([0-9a-f]{32})\.([0-9a-f]{64})$/;

export interface RefreshCookie {
  value: string;
  expiresAt: Date;
}

export interface StartedSession {
  sid: string;
  cookie: RefreshCookie;
}

function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

// Calculated from the old secret and a server key. Tabs that send the same cookie at the same time
// therefore get the same new cookie, and nobody without the key can work it out.
function nextSecret(sid: string, secret: string): string {
  return createHmac("sha256", env.JWT_ACCESS_SECRET)
    .update(`refresh:${sid}:${secret}`)
    .digest("hex");
}

function parseCookie(raw: string): { sid: string; secret: string } | null {
  const match = COOKIE_PATTERN.exec(raw);
  return match ? { sid: match[1]!, secret: match[2]! } : null;
}

function idleExpiry(now: number, maxExpiresAt: Date): Date {
  return new Date(Math.min(now + env.REFRESH_TOKEN_TTL_DAYS * DAY_MS, maxExpiresAt.getTime()));
}

export async function startSession(
  userId: string,
  userAgent: string | undefined,
  dbSession?: ClientSession,
): Promise<StartedSession> {
  const sid = randomBytes(16).toString("hex");
  const secret = randomBytes(32).toString("hex");
  const now = Date.now();
  const maxExpiresAt = new Date(now + env.SESSION_MAX_DAYS * DAY_MS);
  const expiresAt = idleExpiry(now, maxExpiresAt);
  const session = new Session({
    sid,
    userId,
    currentHash: hashSecret(secret),
    device: deviceName(userAgent),
    lastUsedAt: new Date(now),
    expiresAt,
    maxExpiresAt,
  });
  await session.save({ session: dbSession });
  return { sid, cookie: { value: `${sid}.${secret}`, expiresAt } };
}

/** Keeps the most recently used devices and signs out the rest. */
export async function endOldestSessions(userId: string): Promise<void> {
  const extra = await Session.find({ userId })
    .sort({ lastUsedAt: -1, _id: -1 })
    .skip(MAX_SESSIONS)
    .select("_id");
  if (extra.length > 0) await Session.deleteMany({ $or: extra.map(({ _id }) => ({ _id })) });
}

function notExpired() {
  return { expiresAt: mongoose.trusted({ $gt: new Date() }) };
}

export async function isSessionActive(sid: string, userId: string): Promise<boolean> {
  return (await Session.exists({ sid, userId, ...notExpired() })) !== null;
}

export async function listSessions(userId: string, currentSid: string): Promise<SessionResponse[]> {
  const sessions = await Session.find({ userId, ...notExpired() }).sort({
    lastUsedAt: -1,
    _id: -1,
  });
  return sessions.map((session) => ({
    id: session.id,
    device: session.device,
    createdAt: session.createdAt.toISOString(),
    lastUsedAt: session.lastUsedAt.toISOString(),
    current: session.sid === currentSid,
  }));
}

export async function endSessionById(userId: string, id: string): Promise<void> {
  const { deletedCount } = await Session.deleteOne({ _id: id, userId });
  if (deletedCount === 0) throw new AppError("NOT_FOUND", "Device not found");
}

export async function endOtherSessions(userId: string, currentSid: string): Promise<void> {
  await Session.deleteMany({ userId, sid: mongoose.trusted({ $ne: currentSid }) });
}

export interface RefreshedSession extends StartedSession {
  userId: string;
}

/** Swaps the cookie's secret for the next one. An old secret ends the session, because it was copied. */
export async function refreshSession(raw: string): Promise<RefreshedSession> {
  const cookie = parseCookie(raw);
  if (!cookie) throw new AppError("UNAUTHORIZED", "Invalid refresh token");
  const { sid, secret } = cookie;
  const hash = hashSecret(secret);

  // The swap can lose against another tab. The second pass then finds this secret in `recent`.
  for (let attempt = 0; attempt < 3; attempt++) {
    const now = Date.now();
    const session = await Session.findOne({ sid });
    if (!session) throw new AppError("UNAUTHORIZED", "Invalid refresh token");
    if (session.expiresAt.getTime() <= now) {
      throw new AppError("UNAUTHORIZED", "Refresh token expired");
    }
    const userId = String(session.userId);

    if (session.currentHash === hash) {
      const next = nextSecret(sid, secret);
      const expiresAt = idleExpiry(now, session.maxExpiresAt);
      const { modifiedCount } = await Session.updateOne(
        { sid, currentHash: hash },
        {
          $set: { currentHash: hashSecret(next), lastUsedAt: new Date(now), expiresAt },
          $push: { recent: { $each: [{ hash, usedAt: new Date(now) }], $slice: -MAX_RECENT } },
        },
      );
      if (modifiedCount === 1)
        return { sid, userId, cookie: { value: `${sid}.${next}`, expiresAt } };
      continue;
    }

    const used = session.recent.find((entry) => entry.hash === hash);
    if (used && now - used.usedAt.getTime() <= env.REFRESH_GRACE_SECONDS * 1000) {
      // Another tab was faster, or the reply was lost. Calculate forward to the current secret.
      let candidate = secret;
      for (let step = 0; step < MAX_RECENT; step++) {
        candidate = nextSecret(sid, candidate);
        if (hashSecret(candidate) === session.currentHash) {
          const { expiresAt } = session;
          return { sid, userId, cookie: { value: `${sid}.${candidate}`, expiresAt } };
        }
      }
      // Only possible just after the server key changed. Not a theft, so the session stays.
      throw new AppError("UNAUTHORIZED", "Invalid refresh token");
    }

    await Session.deleteOne({ sid });
    throw new AppError("UNAUTHORIZED", "Refresh token reuse detected");
  }
  throw new AppError("UNAUTHORIZED", "Invalid refresh token");
}

/** Works with an older cookie too, because another tab may have refreshed just before. */
export async function endSession(raw: string): Promise<void> {
  const cookie = parseCookie(raw);
  if (cookie) await Session.deleteOne({ sid: cookie.sid });
}
