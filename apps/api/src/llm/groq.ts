import { z } from "zod";
import { env } from "../config/env";
import {
  LlmError,
  type EmbedRequest,
  type EmbedResult,
  type GenerateRequest,
  type GenerateResult,
  type LlmProvider,
} from "./types";

const ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_TIMEOUT_MS = 30_000;
const PAID_USAGE_PATTERN =
  /payment required|paid usage|payment method|billing|insufficient credits|add credits|buy credits|upgrade.{0,20}plan/i;

const responseSchema = z.object({
  choices: z.array(
    z.object({
      message: z.object({ content: z.string().nullable() }),
    }),
  ),
  model: z.string().optional(),
  usage: z
    .object({
      prompt_tokens: z.number().optional(),
      completion_tokens: z.number().optional(),
    })
    .optional(),
});

export interface GroqOptions {
  apiKey: string;
  model: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function retryAfterMs(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : null;
}

export class GroqProvider implements LlmProvider {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: GroqOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    const model = req.model ?? this.model;
    const messages = [
      ...(req.system ? [{ role: "system" as const, content: req.system }] : []),
      { role: "user" as const, content: req.prompt },
    ];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages,
          ...(req.json ? { response_format: { type: "json_object" } } : {}),
          ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
          ...(req.maxOutputTokens !== undefined ? { max_tokens: req.maxOutputTokens } : {}),
        }),
        signal: controller.signal,
      });
    } catch (error) {
      const message =
        error instanceof Error && error.name === "AbortError"
          ? "Groq request timed out"
          : "Groq request failed";
      throw new LlmError("provider", message);
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 429) {
      throw new LlmError(
        "rate_limited",
        "Groq rate limit reached",
        retryAfterMs(response.headers.get("retry-after")),
      );
    }
    if (response.status === 402) {
      throw new LlmError("provider", "Groq requested paid usage; stopping evaluation");
    }
    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      if (PAID_USAGE_PATTERN.test(errorText)) {
        throw new LlmError("provider", "Groq requested paid usage; stopping evaluation");
      }
      throw new LlmError("provider", `Groq request failed with HTTP ${response.status}`);
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new LlmError("invalid_output", "Groq returned invalid JSON");
    }
    const parsed = responseSchema.safeParse(body);
    if (!parsed.success) throw new LlmError("invalid_output", "Unexpected Groq response");

    const text = parsed.data.choices[0]?.message.content;
    if (text === null || text === undefined || !text.trim()) {
      throw new LlmError("invalid_output", "Groq returned no text");
    }
    return {
      text,
      model: parsed.data.model ?? model,
      tokensIn: parsed.data.usage?.prompt_tokens ?? 0,
      tokensOut: parsed.data.usage?.completion_tokens ?? 0,
    };
  }

  async embed(_req: EmbedRequest): Promise<EmbedResult> {
    throw new LlmError("unavailable", "Groq eval adapter supports text generation only");
  }
}

export function createGroqEvalProvider(): GroqProvider {
  if (!env.GROQ_API_KEY) {
    throw new LlmError("unavailable", "GROQ_API_KEY is not configured");
  }
  if (!env.EVAL_GROQ_MODEL) {
    throw new LlmError("unavailable", "EVAL_GROQ_MODEL must be set from the Groq console");
  }
  return new GroqProvider({ apiKey: env.GROQ_API_KEY, model: env.EVAL_GROQ_MODEL });
}
