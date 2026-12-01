import { env } from "../config/env";
import { GeminiProvider } from "./gemini";
import { createGroqEvalProvider } from "./groq";
import type { LlmProvider } from "./types";

export interface EvalProviderConfig {
  name: string;
  slug: string;
  model: string;
  provider: LlmProvider;
}

export function createEvalProviders(): EvalProviderConfig[] {
  if (env.NODE_ENV === "production") {
    throw new Error("Live eval recording must not run with NODE_ENV=production");
  }
  if (!env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is required for live eval recording");
  if (!env.EVAL_GEMMA_MODEL) throw new Error("Set EVAL_GEMMA_MODEL to the exact console model ID");
  if (!env.GROQ_API_KEY) throw new Error("GROQ_API_KEY is required for live eval recording");
  if (!env.EVAL_GROQ_MODEL) {
    throw new Error("Set EVAL_GROQ_MODEL to the exact Groq console model ID");
  }

  const gemini = (model: string) =>
    new GeminiProvider({
      apiKey: env.GEMINI_API_KEY,
      textModel: model,
      embedModel: env.GEMINI_EMBED_MODEL,
      dimensions: env.EMBED_DIMENSIONS,
      attempts: 1,
      baseDelayMs: 0,
    });

  return [
    {
      name: "Gemini Flash Lite",
      slug: "gemini-flash-lite",
      model: env.GEMINI_TEXT_MODEL,
      provider: gemini(env.GEMINI_TEXT_MODEL),
    },
    {
      name: "Gemma",
      slug: "gemma",
      model: env.EVAL_GEMMA_MODEL,
      provider: gemini(env.EVAL_GEMMA_MODEL),
    },
    {
      name: "Groq",
      slug: "groq",
      model: env.EVAL_GROQ_MODEL,
      provider: createGroqEvalProvider(),
    },
  ];
}
