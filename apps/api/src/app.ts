import express, { type Request } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { pinoHttp } from "pino-http";
import { corsOrigins, env } from "./config/env";
import { logger } from "./logger";
import { AppError } from "./errors/AppError";
import { errorHandler, notFoundHandler } from "./errors/handler";
import { healthRouter } from "./routes/health";
import { authRouter } from "./routes/auth";
import { workspaceRouter } from "./routes/workspaces";
import { inviteRouter } from "./routes/invites";
import { taskRouter } from "./routes/tasks";
import { aiRouter } from "./routes/ai";

export function createApp() {
  const app = express();

  app.set("trust proxy", env.TRUST_PROXY_HOPS);

  app.use(
    pinoHttp({
      logger,
      customProps: (req) => {
        const expressReq = req as Request;
        return {
          requestIp: expressReq.ip,
          xForwardedFor: req.headers["x-forwarded-for"] ?? null,
        };
      },
    }),
  );
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => callback(null, !origin || corsOrigins.includes(origin)),
      credentials: true,
      allowedHeaders: ["Content-Type", "Authorization"],
    }),
  );

  app.use(healthRouter);

  app.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  app.use(
    rateLimit({
      windowMs: env.RATE_LIMIT_WINDOW_MS,
      limit: env.RATE_LIMIT_MAX,
      skip: () => env.RATE_LIMIT_ENABLED !== "true",
      standardHeaders: "draft-7",
      legacyHeaders: false,
      handler: (_req, _res, next) =>
        next(new AppError("RATE_LIMITED", "Too many requests, try again later")),
    }),
  );

  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  if (env.RATE_LIMIT_ENABLED === "true") {
    // Lenient: covers /auth/me + /auth/refresh (normal traffic)
    const authLimiter = rateLimit({
      windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
      limit: env.AUTH_RATE_LIMIT_MAX,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      handler: (_req, _res, next) =>
        next(new AppError("RATE_LIMITED", "Too many auth requests, try again later")),
    });
    app.use("/auth", authLimiter);

    // Strict: where passwords can be guessed
    const bruteLimiter = rateLimit({
      windowMs: env.AUTH_BRUTE_LIMIT_WINDOW_MS,
      limit: env.AUTH_BRUTE_LIMIT_MAX,
      skipSuccessfulRequests: true,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      handler: (_req, _res, next) =>
        next(new AppError("RATE_LIMITED", "Too many auth attempts, try again later")),
    });
    app.use("/auth/login", bruteLimiter);
    app.use("/auth/register", bruteLimiter);
    app.use("/auth/change-password", bruteLimiter);

    const inviteLimiter = rateLimit({
      windowMs: env.INVITE_RATE_LIMIT_WINDOW_MS,
      limit: env.INVITE_RATE_LIMIT_MAX,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      handler: (_req, _res, next) =>
        next(new AppError("RATE_LIMITED", "Too many invite requests, try again later")),
    });
    app.use("/invites", inviteLimiter);
  }

  app.use(authRouter);
  app.use(workspaceRouter);
  app.use(inviteRouter);
  app.use(taskRouter);

  if (env.RATE_LIMIT_ENABLED === "true") {
    const aiLimiter = rateLimit({
      windowMs: env.AI_RATE_LIMIT_WINDOW_MS,
      limit: env.AI_RATE_LIMIT_MAX,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      handler: (_req, _res, next) =>
        next(new AppError("RATE_LIMITED", "Too many AI requests, try again later")),
    });
    app.use("/ai", aiLimiter);
  }
  app.use(aiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
