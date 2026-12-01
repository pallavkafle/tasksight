import { describe, expect, it } from "vitest";
import { GroqProvider, type GroqOptions } from "../src/llm/groq";
import { LlmError } from "../src/llm/types";

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function success(text: string) {
  return jsonResponse({
    model: "groq-model",
    choices: [{ message: { content: text } }],
    usage: { prompt_tokens: 11, completion_tokens: 7 },
  });
}

function setup(steps: Array<Response | Error>, overrides: Partial<GroqOptions> = {}) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const queue = [...steps];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const step = queue.shift();
    if (!step) throw new Error("no response queued");
    if (step instanceof Error) throw step;
    return step;
  }) as typeof fetch;
  const provider = new GroqProvider({
    apiKey: "test-secret",
    model: "configured-model",
    fetchImpl,
    ...overrides,
  });
  return { provider, calls };
}

const bodyOf = (call: { init: RequestInit }) => JSON.parse(String(call.init.body));

describe("GroqProvider.generate", () => {
  it("uses the OpenAI-compatible endpoint and reports usage without exposing the key", async () => {
    const { provider, calls } = setup([success("hello")]);
    const result = await provider.generate({ prompt: "hi" });

    expect(result).toEqual({
      text: "hello",
      model: "groq-model",
      tokensIn: 11,
      tokensOut: 7,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(calls[0]!.url).not.toContain("test-secret");
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe(
      "Bearer test-secret",
    );
  });

  it("sends the configured model and maps JSON, system, temperature, and token options", async () => {
    const { provider, calls } = setup([success("{}")]);
    await provider.generate({
      prompt: "return json",
      system: "be precise",
      json: true,
      temperature: 0,
      maxOutputTokens: 120,
    });

    expect(bodyOf(calls[0]!)).toEqual({
      model: "configured-model",
      messages: [
        { role: "system", content: "be precise" },
        { role: "user", content: "return json" },
      ],
      response_format: { type: "json_object" },
      temperature: 0,
      max_tokens: 120,
    });
  });

  it("allows an explicit model override", async () => {
    const { provider, calls } = setup([success("ok")]);
    await provider.generate({ prompt: "p", model: "console-model" });
    expect(bodyOf(calls[0]!).model).toBe("console-model");
  });

  it("reports 429 and retry-after without retrying", async () => {
    const { provider, calls } = setup([
      jsonResponse({ error: { message: "rate limited" } }, 429, { "retry-after": "2" }),
      success("must not be requested"),
    ]);
    const error = await provider.generate({ prompt: "p" }).catch((value) => value);

    expect(error).toBeInstanceOf(LlmError);
    expect(error).toMatchObject({ reason: "rate_limited", retryAfterMs: 2000 });
    expect(calls).toHaveLength(1);
  });

  it("stops when the provider requires paid usage", async () => {
    const { provider, calls } = setup([jsonResponse({ error: "payment required" }, 402)]);
    const error = await provider.generate({ prompt: "p" }).catch((value) => value);

    expect(error).toMatchObject({ reason: "provider" });
    expect(error.message).toContain("paid usage");
    expect(calls).toHaveLength(1);
  });

  it("stops on paid-usage warnings in other HTTP error responses", async () => {
    const { provider, calls } = setup([
      jsonResponse({ error: "Billing account needs a payment method" }, 403),
    ]);
    const error = await provider.generate({ prompt: "p" }).catch((value) => value);

    expect(error).toMatchObject({ reason: "provider" });
    expect(error.message).toContain("paid usage");
    expect(calls).toHaveLength(1);
  });

  it("does not retry other HTTP errors or expose the response body", async () => {
    const { provider, calls } = setup([
      jsonResponse({ error: "test-secret is invalid" }, 403),
      success("must not be requested"),
    ]);
    const error = await provider.generate({ prompt: "p" }).catch((value) => value);

    expect(error).toMatchObject({ reason: "provider" });
    expect(error.message).not.toContain("test-secret");
    expect(calls).toHaveLength(1);
  });

  it("rejects malformed or empty model responses", async () => {
    const malformed = setup([jsonResponse({ choices: [] })]);
    await expect(malformed.provider.generate({ prompt: "p" })).rejects.toMatchObject({
      reason: "invalid_output",
    });

    const empty = setup([success("  ")]);
    await expect(empty.provider.generate({ prompt: "p" })).rejects.toMatchObject({
      reason: "invalid_output",
    });
  });

  it("does not retry a network failure", async () => {
    const { provider, calls } = setup([
      new Error("socket error"),
      success("must not be requested"),
    ]);
    await expect(provider.generate({ prompt: "p" })).rejects.toMatchObject({ reason: "provider" });
    expect(calls).toHaveLength(1);
  });
});

describe("GroqProvider.embed", () => {
  it("fails explicitly because this eval adapter is text-generation only", async () => {
    const { provider } = setup([]);
    await expect(
      provider.embed({ text: "text", taskType: "RETRIEVAL_QUERY" }),
    ).rejects.toMatchObject({ reason: "unavailable" });
  });
});
