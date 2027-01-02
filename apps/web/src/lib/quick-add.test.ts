import { describe, expect, it } from "vitest";
import { ApiError } from "./api";
import { shouldOpenManualForm } from "./quick-add";

describe("shouldOpenManualForm", () => {
  it.each(["VALIDATION_ERROR", "UNAUTHORIZED", "FORBIDDEN"])("keeps %s errors inline", (code) => {
    expect(shouldOpenManualForm(new ApiError(code, "Request rejected"))).toBe(false);
  });

  it.each(["NETWORK", "RATE_LIMITED", "INTERNAL"])("opens the form for %s errors", (code) => {
    expect(shouldOpenManualForm(new ApiError(code, "Request failed"))).toBe(true);
  });

  it.each(["ai.workspace", "ai.consent"])("opens the form when %s is missing", (path) => {
    const error = new ApiError("FORBIDDEN", "Refused", [{ path, message: "Refused" }]);
    expect(shouldOpenManualForm(error)).toBe(true);
  });

  it("opens the form for unknown errors", () => {
    expect(shouldOpenManualForm(new Error("Unexpected failure"))).toBe(true);
    expect(shouldOpenManualForm({ message: "Failed response check" })).toBe(true);
  });
});
