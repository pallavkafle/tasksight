import { Router, type Request, type Response } from "express";
import {
  changePasswordSchema,
  loginSchema,
  registerSchema,
  setAiConsentSchema,
  type ChangePasswordInput,
  type LoginInput,
  type RegisterInput,
  type SetAiConsentInput,
} from "@tasksight/shared";
import { env } from "../config/env";
import { AppError } from "../errors/AppError";
import { objectIdParam } from "../middleware/param";
import { requireAuth } from "../middleware/requireAuth";
import { validateBody } from "../middleware/validate";
import * as service from "../modules/auth/service";
import {
  endOtherSessions,
  endSession,
  endSessionById,
  listSessions,
} from "../modules/auth/sessions";

const COOKIE_NAME = "refreshToken";
const COOKIE_PATH = "/api/auth";

function setRefreshCookie(res: Response, value: string, expiresAt: Date): void {
  res.cookie(COOKIE_NAME, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: COOKIE_PATH,
    expires: expiresAt,
  });
}

function readRefreshCookie(req: Request): string {
  const raw = req.cookies?.[COOKIE_NAME];
  if (typeof raw !== "string" || raw.length === 0) {
    throw new AppError("UNAUTHORIZED", "Missing refresh token cookie");
  }
  return raw;
}

export const authRouter = Router();

authRouter.post("/auth/register", validateBody(registerSchema), async (req, res) => {
  const result = await service.register(req.valid?.body as RegisterInput, req.get("user-agent"));
  setRefreshCookie(res, result.refreshCookie.value, result.refreshCookie.expiresAt);
  res.status(201).json(result.body);
});

authRouter.post("/auth/login", validateBody(loginSchema), async (req, res) => {
  const result = await service.login(req.valid?.body as LoginInput, req.get("user-agent"));
  setRefreshCookie(res, result.refreshCookie.value, result.refreshCookie.expiresAt);
  res.status(200).json(result.body);
});

authRouter.post("/auth/refresh", async (req, res) => {
  const result = await service.refresh(readRefreshCookie(req));
  setRefreshCookie(res, result.refreshCookie.value, result.refreshCookie.expiresAt);
  res.status(200).json(result.body);
});

authRouter.post("/auth/logout", async (req, res) => {
  const raw = req.cookies?.[COOKIE_NAME];
  if (typeof raw === "string" && raw.length > 0) await endSession(raw);
  res.clearCookie(COOKIE_NAME, { path: COOKIE_PATH });
  res.status(204).end();
});

authRouter.get("/auth/me", requireAuth, (req, res) => {
  res.status(200).json({ user: req.user });
});

authRouter.put(
  "/auth/me/ai-consent",
  requireAuth,
  validateBody(setAiConsentSchema),
  async (req, res) => {
    const input = req.valid?.body as SetAiConsentInput;
    res.status(200).json({ user: await service.setAiConsent(req.user!.id, input) });
  },
);

authRouter.post(
  "/auth/change-password",
  requireAuth,
  validateBody(changePasswordSchema),
  async (req, res) => {
    const input = req.valid?.body as ChangePasswordInput;
    await service.changePassword(req.user!.id, req.sessionId!, input);
    res.status(204).end();
  },
);

authRouter.get("/auth/sessions", requireAuth, async (req, res) => {
  res.status(200).json({ sessions: await listSessions(req.user!.id, req.sessionId!) });
});

authRouter.post("/auth/sessions/revoke-others", requireAuth, async (req, res) => {
  await endOtherSessions(req.user!.id, req.sessionId!);
  res.status(204).end();
});

authRouter.delete("/auth/sessions/:sessionId", requireAuth, async (req, res) => {
  await endSessionById(req.user!.id, objectIdParam(req, "sessionId"));
  res.status(204).end();
});
