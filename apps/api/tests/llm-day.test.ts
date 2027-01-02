import { describe, expect, it } from "vitest";
import { nextPacificDayStart, pacificDayStart } from "../src/llm/day";

describe("pacificDayStart", () => {
  it("is 08:00 UTC in winter and 07:00 UTC in summer", () => {
    expect(pacificDayStart(Date.UTC(2026, 0, 15, 12)).toISOString()).toBe(
      "2026-01-15T08:00:00.000Z",
    );
    expect(pacificDayStart(Date.UTC(2026, 6, 15, 12)).toISOString()).toBe(
      "2026-07-15T07:00:00.000Z",
    );
  });

  it("is correct on the days the clocks change", () => {
    expect(pacificDayStart(Date.UTC(2026, 2, 8, 20)).toISOString()).toBe(
      "2026-03-08T08:00:00.000Z",
    );
    expect(pacificDayStart(Date.UTC(2026, 10, 1, 20)).toISOString()).toBe(
      "2026-11-01T07:00:00.000Z",
    );
  });

  it("returns the previous Pacific day just after midnight UTC", () => {
    expect(pacificDayStart(Date.UTC(2026, 0, 15, 0, 30)).toISOString()).toBe(
      "2026-01-14T08:00:00.000Z",
    );
  });
});

describe("nextPacificDayStart", () => {
  it("is the next midnight, also when the clocks change that day", () => {
    const next = (...at: [number, number, number, number]) =>
      nextPacificDayStart(Date.UTC(...at)).toISOString();
    expect(next(2026, 0, 15, 12)).toBe("2026-01-16T08:00:00.000Z");
    expect(next(2026, 2, 8, 20)).toBe("2026-03-09T07:00:00.000Z"); // 23-hour day
    expect(next(2026, 10, 1, 20)).toBe("2026-11-02T08:00:00.000Z"); // 25-hour day
  });
});
