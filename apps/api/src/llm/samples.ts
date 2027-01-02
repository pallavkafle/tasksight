import type { LlmFeature } from "@tasksight/shared";

// Saved answers used when the AI is rate limited, over quota, has no key, or is down.
// Synthetic data only. Each sample must pass the schema of its feature; edit its
// sample here and keep a test that the sample passes that schema.
// parse_task has no sample on purpose: a saved task would replace what the user typed.
const SAMPLES: Partial<Record<LlmFeature, string>> = {
  subtasks: JSON.stringify({
    subtasks: [
      { title: "Outline the steps" },
      { title: "Do the first step" },
      { title: "Review the result" },
    ],
  }),
  ask: "This is a saved sample answer, shown because the AI service is busy right now. Please try again in a moment.",
};

export function sampleFor(feature: LlmFeature): string | null {
  return Object.hasOwn(SAMPLES, feature) ? (SAMPLES[feature] ?? null) : null;
}
