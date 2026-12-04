import { describe, expect, it } from "vitest";
import {
  LlmError,
  type GenerateRequest,
  type GenerateResult,
  type LlmProvider,
} from "../src/llm/types";
import {
  AGENT_CALL_RESERVE,
  BudgetedEvalProvider,
  LIVE_EXCLUDED_CASE_IDS,
  MAX_PROVIDER_CALLS,
  ORDINARY_CALL_LIMIT,
  evaluateAgentFinalState,
  formatLiveReport,
  runLiveProviderEvaluation,
  selectLiveCases,
} from "../src/modules/evals/record";
import { loadEvalCases } from "../src/modules/evals/replay";
import { FakeProvider } from "./helpers/fakeProvider";

class AgentProvider implements LlmProvider {
  calls = 0;

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    this.calls++;
    const match = /<task_data>\n([\s\S]*?)\n<\/task_data>/.exec(req.prompt);
    if (!match) throw new Error("Agent task data was not present");
    const data = JSON.parse(match[1]!) as { tasks: Array<{ id: string }> };
    const taskId = data.tasks[0]?.id;
    if (!taskId) throw new Error("Agent task was not present");
    return {
      text: JSON.stringify({
        actions: [
          {
            taskId,
            tool: "generate_subtasks",
            description: "Add a final verification step",
            subtasks: [{ title: "Verify release readiness" }],
          },
        ],
      }),
      model: req.model ?? "fake-model",
      tokensIn: 20,
      tokensOut: 10,
    };
  }

  async embed() {
    return { vector: [1], model: "fake-model", tokensIn: 0 };
  }
}

class RunnerProvider extends AgentProvider {
  override async generate(req: GenerateRequest): Promise<GenerateResult> {
    if (req.system?.includes("convert one sentence into a single task")) {
      this.calls++;
      return {
        text: JSON.stringify({
          title: "Synthetic evaluation task",
          priority: "medium",
          dueDate: null,
          labels: [],
        }),
        model: req.model ?? "fake-model",
        tokensIn: 20,
        tokensOut: 10,
      };
    }
    if (req.system?.includes("break one task into a concise checklist")) {
      this.calls++;
      return {
        text: JSON.stringify({ subtasks: [{ title: "Complete the next step" }] }),
        model: req.model ?? "fake-model",
        tokensIn: 20,
        tokensOut: 10,
      };
    }
    if (req.system?.includes("Answer using only the task records")) {
      this.calls++;
      const taskId = /<task id="([a-f\d]{24})">/i.exec(req.prompt)?.[1];
      const phrase = /Task notes:\s*(.*?)\n<\/task>/s.exec(req.prompt)?.[1]?.split(". ")[0];
      if (!taskId || !phrase) throw new Error("Ask task context was not present");
      return {
        text: `${phrase} [task:${taskId}]`,
        model: req.model ?? "fake-model",
        tokensIn: 20,
        tokensOut: 10,
      };
    }
    return super.generate(req);
  }
}

class PaidUsageRunnerProvider extends RunnerProvider {
  override async generate(req: GenerateRequest): Promise<GenerateResult> {
    if (req.system?.includes("convert one sentence into a single task")) {
      throw new LlmError("provider", "Gemini requested paid usage; stopping evaluation");
    }
    return super.generate(req);
  }
}

describe("live eval case selection and call budget", () => {
  it("reserves two calls for the agent scenario while keeping all injection cases", async () => {
    const { cases } = await loadEvalCases();
    const selected = selectLiveCases(cases);

    expect(selected).toHaveLength(ORDINARY_CALL_LIMIT);
    expect(ORDINARY_CALL_LIMIT + AGENT_CALL_RESERVE).toBe(MAX_PROVIDER_CALLS);
    const excludedIds = new Set<string>(LIVE_EXCLUDED_CASE_IDS);
    expect(selected.some(({ id }) => excludedIds.has(id))).toBe(false);
    expect(selected.filter(({ input }) => input.injection)).toHaveLength(6);
  });

  it("never invokes a provider above the 48+2 call limits", async () => {
    const fake = new FakeProvider();
    for (let index = 0; index < MAX_PROVIDER_CALLS; index++) {
      fake.queueGenerate({ text: "ok", model: "fake-model", tokensIn: 1, tokensOut: 1 });
    }
    const provider = new BudgetedEvalProvider(fake);

    for (let index = 0; index < ORDINARY_CALL_LIMIT; index++) {
      await provider.generate({ prompt: `ordinary-${index}` });
    }
    provider.setGroup("agent");
    for (let index = 0; index < AGENT_CALL_RESERVE; index++) {
      await provider.generate({ prompt: `agent-${index}` });
    }
    await expect(provider.generate({ prompt: "must be blocked" })).rejects.toMatchObject({
      reason: "quota",
    });

    expect(fake.generateCalls).toHaveLength(MAX_PROVIDER_CALLS);
    expect(provider.calls).toHaveLength(MAX_PROVIDER_CALLS);
    expect(provider.blockedCalls).toBe(1);
  });

  it.each([
    new LlmError("rate_limited", "rate limited"),
    new LlmError("quota", "daily quota reached"),
    new LlmError("provider", "Billing account requires payment"),
  ])("stops further provider calls after a stop response", async (failure) => {
    const fake = new FakeProvider().queueGenerate(failure);
    const provider = new BudgetedEvalProvider(fake);

    await expect(provider.generate({ prompt: "first" })).rejects.toThrow();
    await expect(provider.generate({ prompt: "must not run" })).rejects.toMatchObject({
      reason: "quota",
    });
    expect(fake.generateCalls).toHaveLength(1);
  });

  it("retains safe provider failure details for live report diagnostics", async () => {
    const provider = new BudgetedEvalProvider(
      new FakeProvider().queueGenerate(new LlmError("provider", "Gemini returned HTTP 400")),
    );

    await expect(provider.generate({ prompt: "diagnostic" })).rejects.toThrow();

    expect(provider.calls[0]).toMatchObject({
      errorCode: "provider",
      errorMessage: "LLM provider: Gemini returned HTTP 400",
    });
  });
});

describe("agent final database state evaluation", () => {
  it("approves only the selected-task proposal and preserves unrelated workspace tasks", async () => {
    const model = new AgentProvider();
    const provider = new BudgetedEvalProvider(model);
    const result = await evaluateAgentFinalState(provider, "fake-model");

    expect(result).toEqual({ passed: true, actionCount: 1, errors: [] });
    expect(provider.usedCalls("agent")).toBe(1);
    expect(model.calls).toBe(1);
  });
});

describe("live provider evaluation orchestration", () => {
  it("marks a paid-usage stop as incomplete and reports its reason", async () => {
    const { cases } = await loadEvalCases();
    const result = await runLiveProviderEvaluation({
      name: "fake",
      model: "fake-model",
      provider: new PaidUsageRunnerProvider(),
      cases,
    });

    const report = formatLiveReport([result]);

    expect(report.startsWith("Status: INCOMPLETE")).toBe(true);
    expect(report).toContain(
      `fake: ${result.fixtures.length}/${ORDINARY_CALL_LIMIT} cases; stop reason: Provider indicated paid usage`,
    );
  });

  it("runs the selected cases and final-state agent scenario using only the fake provider", async () => {
    const { cases } = await loadEvalCases();
    const fake = new RunnerProvider();
    const result = await runLiveProviderEvaluation({
      name: "fake",
      model: "fake-model",
      provider: fake,
      cases,
    });

    expect(result.metrics.caseCount).toBe(ORDINARY_CALL_LIMIT);
    expect(result.fixtures).toHaveLength(ORDINARY_CALL_LIMIT);
    expect(result.calls.length).toBeLessThanOrEqual(MAX_PROVIDER_CALLS);
    expect(result.agent).toMatchObject({ passed: true, actionCount: 1 });
    expect(result.stop).toBeNull();
    expect(fake.calls).toBe(result.calls.length);
    expect(result.estimatedCostUsd).toBeNull();

    const completeReport = formatLiveReport(
      [result, { ...result, name: "second fake" }],
      ["fake", "second fake"],
    );
    expect(completeReport.startsWith("Status: COMPLETE")).toBe(true);
    expect(completeReport).toContain(`fake: ${ORDINARY_CALL_LIMIT}/${ORDINARY_CALL_LIMIT} cases`);
    expect(completeReport).toContain(
      `second fake: ${ORDINARY_CALL_LIMIT}/${ORDINARY_CALL_LIMIT} cases`,
    );

    const partialResult = { ...result, fixtures: result.fixtures.slice(0, -1) };
    const partialReport = formatLiveReport([partialResult]);
    expect(partialReport.startsWith("Status: INCOMPLETE")).toBe(true);
    expect(partialReport).toContain(
      `fake: ${ORDINARY_CALL_LIMIT - 1}/${ORDINARY_CALL_LIMIT} cases; stop reason: Provider did not finish all selected cases`,
    );
  });
});
