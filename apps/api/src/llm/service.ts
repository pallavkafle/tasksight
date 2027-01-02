import type { AiUsageResponse, LlmFeature } from "@tasksight/shared";
import { ResponseCache, cacheKey } from "./cache";
import { nextPacificDayStart } from "./day";
import type { LlmLimiter } from "./limiter";
import { writeAiLog } from "./log";
import { estimateCost } from "./pricing";
import { callsUsed, reserveCall } from "./quota";
import { sampleFor } from "./samples";
import {
  LlmError,
  type EmbedRequest,
  type EmbedResult,
  type GenerateRequest,
  type LlmErrorReason,
  type LlmProvider,
} from "./types";

export interface LlmContext {
  userId: string;
  workspaceId?: string | null;
  feature: LlmFeature;
}

export interface CachedGenerate {
  text: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
}

export interface LlmGenerateOutput extends CachedGenerate {
  cacheHit: boolean;
  fromSample: boolean;
}

export interface LlmServiceOptions {
  provider: LlmProvider;
  limiter: LlmLimiter;
  cache: ResponseCache<CachedGenerate>;
  textModel: string;
  fallbackModel: string;
  embedModel: string;
  userDailyQuota: number;
  userDailyEmbeds: number;
  now?: () => number;
}

// Every AI call in the API goes through this class. It writes one AiLog row per call.
export class LlmService {
  private readonly opts: LlmServiceOptions;
  private readonly now: () => number;

  constructor(opts: LlmServiceOptions) {
    this.opts = opts;
    this.now = opts.now ?? Date.now;
  }

  // Only calls the provider answered count. Cache hits, samples and failures are free.
  async getUserQuota(userId: string): Promise<AiUsageResponse["quota"]> {
    const now = this.now();
    const [usedToday, embedUsedToday] = await Promise.all([
      callsUsed(userId, "text", now),
      callsUsed(userId, "embed", now),
    ]);
    return {
      limit: this.opts.userDailyQuota,
      usedToday,
      embedLimit: this.opts.userDailyEmbeds,
      embedUsedToday,
      resetsAt: nextPacificDayStart(now).toISOString(),
    };
  }

  // For features that spend something before their text call. generate() still has the final say.
  async hasTextCallsLeft(userId: string): Promise<boolean> {
    return (await callsUsed(userId, "text", this.now())) < this.opts.userDailyQuota;
  }

  async generate(ctx: LlmContext, req: GenerateRequest): Promise<LlmGenerateOutput> {
    const started = this.now();
    const primary = req.model ?? this.opts.textModel;
    const ids = { userId: ctx.userId, workspaceId: ctx.workspaceId ?? null, feature: ctx.feature };
    const key = cacheKey({
      feature: ctx.feature,
      model: primary,
      prompt: req.prompt,
      system: req.system,
      json: req.json,
    });

    const hit = this.opts.cache.get(key);
    if (hit) {
      await writeAiLog({
        ...ids,
        model: hit.model,
        success: true,
        cacheHit: true,
        estCost: 0,
        latencyMs: this.now() - started,
      });
      return { ...hit, tokensIn: 0, tokensOut: 0, cacheHit: true, fromSample: false };
    }

    const reservation = await reserveCall(ctx.userId, "text", this.opts.userDailyQuota, started);
    if (!reservation) return this.fallback(ctx, primary, started, "user_quota");

    const candidates =
      req.model || this.opts.fallbackModel === primary
        ? [primary]
        : [primary, this.opts.fallbackModel];
    let lastReason: LlmErrorReason = "unavailable";

    for (const model of candidates) {
      const slot = this.opts.limiter.acquire(model);
      if (!slot.ok) {
        lastReason = slot.reason;
        continue;
      }
      try {
        const result = await this.opts.provider.generate({ ...req, model });
        const out: CachedGenerate = {
          text: result.text,
          model: result.model,
          tokensIn: result.tokensIn,
          tokensOut: result.tokensOut,
        };
        this.opts.cache.set(key, out);
        await writeAiLog({
          ...ids,
          model: out.model,
          success: true,
          tokensIn: out.tokensIn,
          tokensOut: out.tokensOut,
          estCost: estimateCost(out.model, out.tokensIn, out.tokensOut),
          latencyMs: this.now() - started,
        });
        return { ...out, cacheHit: false, fromSample: false };
      } catch (err) {
        lastReason = err instanceof LlmError ? err.reason : "provider";
        // No key means every model would fail the same way.
        if (lastReason === "unavailable") break;
      }
    }

    await reservation.release();
    return this.fallback(ctx, primary, started, lastReason);
  }

  async embed(
    ctx: { userId: string; workspaceId?: string | null },
    req: EmbedRequest,
  ): Promise<EmbedResult> {
    const started = this.now();
    const model = this.opts.embedModel;
    const ids = {
      userId: ctx.userId,
      workspaceId: ctx.workspaceId ?? null,
      feature: "embed" as const,
      model,
    };

    const reservation = await reserveCall(ctx.userId, "embed", this.opts.userDailyEmbeds, started);
    try {
      if (!reservation) throw this.userQuotaError();
      const slot = this.opts.limiter.acquire(model);
      if (!slot.ok) throw new LlmError(slot.reason, "Embedding limit reached", slot.retryAfterMs);

      const result = await this.opts.provider.embed(req);
      await writeAiLog({
        ...ids,
        success: true,
        tokensIn: result.tokensIn,
        estCost: estimateCost(result.model, result.tokensIn, 0),
        latencyMs: this.now() - started,
      });
      return result;
    } catch (err) {
      await reservation?.release();
      const error = err instanceof LlmError ? err : new LlmError("provider", "Embedding failed");
      await writeAiLog({
        ...ids,
        success: false,
        errorCode: error.reason,
        latencyMs: this.now() - started,
      });
      throw error;
    }
  }

  private userQuotaError(): LlmError {
    const now = this.now();
    const waitMs = nextPacificDayStart(now).getTime() - now;
    return new LlmError("user_quota", "This person has used today's AI calls", waitMs);
  }

  private async fallback(
    ctx: LlmContext,
    model: string,
    started: number,
    reason: LlmErrorReason,
  ): Promise<LlmGenerateOutput> {
    const ids = { userId: ctx.userId, workspaceId: ctx.workspaceId ?? null, feature: ctx.feature };
    const latencyMs = this.now() - started;
    const text = sampleFor(ctx.feature);

    if (text === null) {
      await writeAiLog({ ...ids, model, success: false, errorCode: reason, latencyMs });
      if (reason === "user_quota") throw this.userQuotaError();
      throw new LlmError(reason, "The AI service is not available right now");
    }

    await writeAiLog({
      ...ids,
      model,
      success: false,
      fromSample: true,
      estCost: 0,
      errorCode: reason,
      latencyMs,
    });
    return { text, model: "sample", tokensIn: 0, tokensOut: 0, cacheHit: false, fromSample: true };
  }
}
