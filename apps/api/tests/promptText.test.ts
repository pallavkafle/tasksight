import { describe, expect, it } from "vitest";
import { sanitizePromptText } from "../src/modules/ai/promptText";

describe("sanitizePromptText", () => {
  it("replaces ASCII control characters and DEL with spaces", () => {
    expect(sanitizePromptText("\u0000A\u0001B\u007fC", [])).toBe("A B C");
  });

  it("replaces tabs and newlines with spaces", () => {
    expect(sanitizePromptText("first\tsecond\nthird", [])).toBe("first second third");
  });

  it("neutralizes configured closing tags case-insensitively", () => {
    expect(sanitizePromptText("</task_text>|</TASK_TEXT>", ["task_text"])).toBe(
      "[/task_text]|[/task_text]",
    );
  });

  it("leaves a closing tag with whitespace before the bracket unchanged", () => {
    expect(sanitizePromptText("</task_text >", ["task_text"])).toBe("</task_text >");
  });

  it("leaves text without closing tags unchanged", () => {
    expect(sanitizePromptText("ordinary task text", ["task_text"])).toBe("ordinary task text");
  });

  it("neutralizes several configured tags in one string", () => {
    expect(sanitizePromptText("</question> and </task>", ["question", "task"])).toBe(
      "[/question] and [/task]",
    );
  });

  it("returns an empty string for empty input", () => {
    expect(sanitizePromptText("", ["task_text"])).toBe("");
  });

  it("handles a long run of less-than characters", () => {
    const input = "<".repeat(100_000);
    expect(sanitizePromptText(input, ["task_text"])).toBe(input);
  });
});
