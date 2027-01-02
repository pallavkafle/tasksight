import type { ErrorRequestHandler, RequestHandler } from "express";
import mongoose from "mongoose";
import type { ApiError } from "@tasksight/shared";
import { LlmError } from "../llm/types";
import { AppError } from "./AppError";

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError("NOT_FOUND", `Route not found: ${req.method} ${req.path}`));
};

// Provider messages can name keys or models, so the user gets a fixed message per reason.
function fromLlmError(err: LlmError): AppError {
  if (err.reason === "user_quota") {
    return new AppError(
      "RATE_LIMITED",
      "You have reached today's AI limit. It resets at midnight US Pacific time.",
    );
  }
  if (err.reason === "quota") {
    return new AppError(
      "RATE_LIMITED",
      "The daily AI limit has been reached. It resets within 24 hours.",
    );
  }
  if (err.reason === "rate_limited") {
    return new AppError(
      "RATE_LIMITED",
      "The AI service is busy. Please wait a minute and try again.",
    );
  }
  return new AppError(
    "INTERNAL",
    "The AI service is not available right now. Please try again later.",
  );
}

// Express 5 forwards async errors here automatically. Never leaks raw errors to the client.
export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  let appError: AppError;
  if (err instanceof AppError) {
    appError = err;
  } else if (err instanceof LlmError) {
    appError = fromLlmError(err);
    req.log.warn({ reason: err.reason }, "AI call failed");
  } else if ((err as { type?: unknown } | null)?.type === "entity.parse.failed") {
    appError = new AppError("VALIDATION_ERROR", "Request body is not valid JSON");
  } else if ((err as { type?: unknown } | null)?.type === "entity.too.large") {
    appError = new AppError("PAYLOAD_TOO_LARGE", "Request body is too large");
  } else if (err instanceof mongoose.Error.CastError) {
    appError = new AppError("VALIDATION_ERROR", "Invalid identifier");
  } else {
    req.log.error({ err }, "unhandled error");
    appError = new AppError("INTERNAL", "Something went wrong");
  }

  const body: ApiError = {
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details ? { details: appError.details } : {}),
    },
  };
  res.status(appError.status).json(body);
};
