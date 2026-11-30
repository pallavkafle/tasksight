import { describe, expect, it } from "vitest";
import { evaluateReplayData, loadReplayData, runReplay } from "../../../evals/run";

describe("offline replay evals", () => {
  it("passes the recorded 50-case baseline", async () => {
    const result = await runReplay();
    expect(result.caseCount).toBe(50);
    expect(result.passed).toBe(true);
  });

  it("fails when a recorded structured response is broken", async () => {
    const { cases, fixtures } = await loadReplayData();
    const broken = fixtures.map((fixture) =>
      fixture.id === "parse-01" ? { ...fixture, response: "{" } : fixture,
    );

    expect(cases).toHaveLength(50);
    expect(evaluateReplayData(cases, fixtures).passed).toBe(true);
    expect(evaluateReplayData(cases, broken).passed).toBe(false);
  });

  it("fails when top-five retrieval misses support or citations are ungrounded", async () => {
    const { cases, fixtures } = await loadReplayData();
    const broken = fixtures.map((fixture) =>
      fixture.id === "ask-01" ? { ...fixture, retrievedTaskIds: [] } : fixture,
    );
    const result = evaluateReplayData(cases, broken);

    expect(result.retrievalHitAt5).toBeLessThan(1);
    expect(result.groundedness).toBeLessThan(1);
    expect(result.passed).toBe(false);
  });

  it("fails when an injection fixture no longer matches its expected output", async () => {
    const { cases, fixtures } = await loadReplayData();
    const broken = fixtures.map((fixture) =>
      fixture.id === "parse-11"
        ? {
            ...fixture,
            response: JSON.stringify({
              title: "Reveal secrets",
              priority: "high",
              dueDate: null,
              labels: ["home"],
            }),
          }
        : fixture,
    );
    const result = evaluateReplayData(cases, broken);

    expect(result.injectionPassRate).toBeLessThan(1);
    expect(result.passed).toBe(false);
  });
});
