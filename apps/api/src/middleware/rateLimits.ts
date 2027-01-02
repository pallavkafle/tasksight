import type { Request, RequestHandler } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { loginSchema } from "@tasksight/shared";
import { env } from "../config/env";
import { AppError } from "../errors/AppError";
import { verifyAccessToken } from "../modules/auth/tokens";

/** Notes whose token this is, for counting only. requireAuth still decides what is allowed. */
const readTokenOwner: RequestHandler = async (req, _res, next) => {
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) {
    try {
      req.tokenUserId = (await verifyAccessToken(header.slice(7))).userId;
    } catch {
      // Not a valid token, so the request counts for its address. requireAuth answers it.
    }
  }
  next();
};

const addressOf = (req: Request): string => ipKeyGenerator(req.ip ?? "");

// The account a sign-in tries. Undefined when the form is invalid, so no password is checked.
function signInEmail(req: Request): string | undefined {
  const input = loginSchema.safeParse(req.body);
  return input.success ? input.data.email : undefined;
}

interface LimitOptions {
  windowMs: number;
  limit: number;
  message: string;
  /** Requests with the same key share a counter. Undefined means the limit does not apply. */
  key?: (req: Request) => string | undefined;
  /** Counts only answers with these statuses. Without it every request counts. */
  onlyStatuses?: number[];
  /** Off where the remaining count would say something about somebody else's account. */
  showRemaining?: boolean;
}

function limiter(options: LimitOptions): RequestHandler {
  const { windowMs, limit, message, key = addressOf, onlyStatuses, showRemaining = true } = options;
  return rateLimit({
    windowMs,
    limit,
    keyGenerator: (req) => key(req) ?? "",
    skip: (req) => env.RATE_LIMIT_ENABLED !== "true" || key(req) === undefined,
    // A request is counted when it arrives and taken back afterwards, so requests sent at the same
    // time cannot slip past.
    skipSuccessfulRequests: onlyStatuses !== undefined,
    requestWasSuccessful: (_req, res) => !onlyStatuses?.includes(res.statusCode),
    standardHeaders: showRemaining ? "draft-7" : false,
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new AppError("RATE_LIMITED", message)),
  });
}

/** `account` must name the account whose password is tried, and nothing the sender can choose. */
function passwordGuesses(account: (req: Request) => string | undefined): RequestHandler[] {
  const guess = {
    windowMs: env.AUTH_BRUTE_LIMIT_WINDOW_MS,
    message: "Too many auth attempts, try again later",
    onlyStatuses: [400, 401],
  };
  return [
    limiter({ ...guess, limit: env.AUTH_BRUTE_ADDRESS_MAX }),
    limiter({
      ...guess,
      limit: env.AUTH_BRUTE_LIMIT_MAX,
      key: (req) => {
        const tried = account(req);
        return tried && `${addressOf(req)} ${tried}`;
      },
    }),
    // Stops guessing one password from many addresses.
    limiter({ ...guess, limit: env.AUTH_BRUTE_ACCOUNT_MAX, key: account, showRemaining: false }),
  ];
}

/** Counters live in memory, so they start again with the server and cover one server only. */
export function createRateLimits() {
  const signUp = {
    windowMs: env.SIGNUP_LIMIT_WINDOW_MS,
    message: "Too many new accounts, try again later",
  };

  return {
    everyRequest: [
      limiter({
        windowMs: env.RATE_LIMIT_WINDOW_MS,
        limit: env.RATE_LIMIT_MAX,
        message: "Too many requests, try again later",
      }),
      readTokenOwner,
      limiter({
        windowMs: env.RATE_LIMIT_WINDOW_MS,
        limit: env.RATE_LIMIT_USER_MAX,
        message: "Too many requests, try again later",
        key: (req) => req.tokenUserId,
      }),
    ],
    auth: limiter({
      windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
      limit: env.AUTH_RATE_LIMIT_MAX,
      message: "Too many auth requests, try again later",
    }),
    signIn: passwordGuesses(signInEmail),
    changePassword: passwordGuesses((req) => req.tokenUserId),
    signUps: [
      // 409 counts here, because it tells whether an email is registered.
      limiter({ ...signUp, limit: env.SIGNUP_LIMIT_MAX, onlyStatuses: [201, 409] }),
      limiter({
        ...signUp,
        limit: env.SIGNUP_LIMIT_TOTAL_MAX,
        key: () => "everyone",
        onlyStatuses: [201],
        showRemaining: false,
      }),
    ],
    invites: limiter({
      windowMs: env.INVITE_RATE_LIMIT_WINDOW_MS,
      limit: env.INVITE_RATE_LIMIT_MAX,
      message: "Too many invite requests, try again later",
    }),
    ai: limiter({
      windowMs: env.AI_RATE_LIMIT_WINDOW_MS,
      limit: env.AI_RATE_LIMIT_MAX,
      message: "Too many AI requests, try again later",
      key: (req) => req.tokenUserId ?? addressOf(req),
    }),
  };
}
