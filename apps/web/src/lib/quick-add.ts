import { aiRefusal } from "./ai-access";
import { ApiError } from "./api";

export function shouldOpenManualForm(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  if (aiRefusal(error)) return true;
  return !["VALIDATION_ERROR", "UNAUTHORIZED", "FORBIDDEN"].includes(error.code);
}
