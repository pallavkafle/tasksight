import express, { type Request } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { corsOrigins, env } from "./config/env";
import { logger } from "./logger";
import { errorHandler, notFoundHandler } from "./errors/handler";
import { createRateLimits } from "./middleware/rateLimits";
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

  const limits = createRateLimits();
  app.use(limits.everyRequest);

  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  app.use("/auth", limits.auth);
  app.use("/auth/login", limits.signIn);
  app.use("/auth/change-password", limits.changePassword);
  app.use("/auth/register", limits.signUps);
  app.use("/invites", limits.invites);
  app.use("/ai", limits.ai);

  app.use(authRouter);
  app.use(workspaceRouter);
  app.use(inviteRouter);
  app.use(taskRouter);
  app.use(aiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
