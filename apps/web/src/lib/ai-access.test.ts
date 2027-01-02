import { describe, expect, it } from "vitest";
import { AI_CONSENT_VERSION } from "@tasksight/shared";
import { aiAccess, aiRefusal } from "./ai-access";
import { ApiError } from "./api";

const on = { aiEnabled: true };
const agreed = { aiConsentVersion: AI_CONSENT_VERSION };

describe("aiAccess", () => {
  it("needs both the workspace switch and the person's agreement", () => {
    expect(aiAccess(on, agreed)).toBe("ready");
    expect(aiAccess({ aiEnabled: false }, agreed)).toBe("workspace-off");
    expect(aiAccess(on, { aiConsentVersion: null })).toBe("not-agreed");
  });

  it("asks again when the person agreed to an older notice", () => {
    expect(aiAccess(on, { aiConsentVersion: AI_CONSENT_VERSION - 1 })).toBe("not-agreed");
  });

  it("is never ready while the workspace or the person is unknown", () => {
    expect(aiAccess(undefined, agreed)).toBe("workspace-off");
    expect(aiAccess(on, null)).toBe("not-agreed");
  });
});

describe("aiRefusal", () => {
  const refused = (path: string) => new ApiError("FORBIDDEN", "No", [{ path, message: "No" }]);

  it("says which permission is missing", () => {
    expect(aiRefusal(refused("ai.workspace"))).toBe("workspace-off");
    expect(aiRefusal(refused("ai.consent"))).toBe("not-agreed");
  });

  it("ignores every other error", () => {
    expect(aiRefusal(refused("title"))).toBeNull();
    expect(aiRefusal(new ApiError("FORBIDDEN", "Insufficient role"))).toBeNull();
    expect(aiRefusal(new Error("No"))).toBeNull();
  });
});
