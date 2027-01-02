import type { RequestHandler } from "express";
import { AppError } from "../errors/AppError";
import { User } from "../models/User";
import { toUser } from "../modules/auth/service";
import { isSessionActive } from "../modules/auth/sessions";
import { verifyAccessToken, type AccessTokenPayload } from "../modules/auth/tokens";

export const requireAuth: RequestHandler = async (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    next(new AppError("UNAUTHORIZED", "Missing Authorization header"));
    return;
  }

  let payload: AccessTokenPayload;
  try {
    payload = await verifyAccessToken(header.slice(7));
  } catch (err) {
    next(err);
    return;
  }

  const [user, active] = await Promise.all([
    User.findById(payload.userId),
    isSessionActive(payload.sid, payload.userId),
  ]);
  if (!active) {
    next(new AppError("UNAUTHORIZED", "This session has ended"));
    return;
  }
  if (!user) {
    next(new AppError("UNAUTHORIZED", "User no longer exists"));
    return;
  }

  req.sessionId = payload.sid;
  req.user = toUser(user);
  next();
};
