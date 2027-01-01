import { SignJWT, jwtVerify } from "jose";
import { env } from "../../config/env";
import { AppError } from "../../errors/AppError";

const encoder = new TextEncoder();

function accessSecret(): Uint8Array {
  if (!env.JWT_ACCESS_SECRET) {
    throw new AppError("INTERNAL", "JWT_ACCESS_SECRET is not configured");
  }
  return encoder.encode(env.JWT_ACCESS_SECRET);
}

export interface AccessTokenPayload {
  userId: string;
  sid: string;
}

/** `sid` ties the token to a session, so ending the session also ends the token. */
export async function signAccessToken(userId: string, sid: string): Promise<string> {
  return new SignJWT({ sub: userId, sid })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(accessSecret());
}

export async function verifyAccessToken(token: string): Promise<AccessTokenPayload> {
  try {
    const { payload } = await jwtVerify(token, accessSecret(), { algorithms: ["HS256"] });
    if (typeof payload.sub !== "string") throw new Error("missing sub");
    if (typeof payload.sid !== "string") throw new Error("missing sid");
    return { userId: payload.sub, sid: payload.sid };
  } catch {
    throw new AppError("UNAUTHORIZED", "Invalid or expired token");
  }
}
