import { z } from "zod";
import { SUBTASK_MAX, subtaskSchema } from "./tasks";

export const LLM_FEATURES = ["parse_task", "subtasks", "ask", "agent", "embed"] as const;
export const llmFeatureSchema = z.enum(LLM_FEATURES);
export type LlmFeature = z.infer<typeof llmFeatureSchema>;

export const aiUsageQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(30).default(7),
});
export type AiUsageQuery = z.infer<typeof aiUsageQuerySchema>;

export const aiUsageMetricsSchema = z.object({
  calls: z.number().int().nonnegative(),
  failures: z.number().int().nonnegative(),
  cacheHits: z.number().int().nonnegative(),
  samples: z.number().int().nonnegative(),
  tokensIn: z.number().int().nonnegative(),
  tokensOut: z.number().int().nonnegative(),
  estCost: z.number().nonnegative().nullable(),
  p95LatencyMs: z.number().nonnegative().nullable(),
});
export type AiUsageMetrics = z.infer<typeof aiUsageMetricsSchema>;

export const aiUsageResponseSchema = z.object({
  days: z.number().int().min(1).max(30),
  byFeature: z.record(llmFeatureSchema, aiUsageMetricsSchema),
  total: aiUsageMetricsSchema,
  quota: z.object({
    limit: z.number().int().nonnegative(),
    usedToday: z.number().int().nonnegative(),
  }),
});
export type AiUsageResponse = z.infer<typeof aiUsageResponseSchema>;

export const askRequestSchema = z
  .object({
    question: z.string().trim().min(1).max(500),
    workspaceId: z.string().min(1),
  })
  .strict();
export type AskRequest = z.infer<typeof askRequestSchema>;

export const subtasksRequestSchema = z
  .object({
    taskId: z.string().min(1),
    workspaceId: z.string().min(1),
  })
  .strict();
export type SubtasksRequest = z.infer<typeof subtasksRequestSchema>;

export const subtasksModelOutputSchema = z
  .object({
    subtasks: z
      .array(
        z
          .object({
            title: z.string().trim().min(1).max(200),
          })
          .strict(),
      )
      .max(SUBTASK_MAX),
  })
  .strict();
export type SubtasksModelOutput = z.infer<typeof subtasksModelOutputSchema>;

export const subtasksResponseSchema = z
  .object({
    subtasks: z.array(subtaskSchema).max(SUBTASK_MAX),
    fromSample: z.boolean(),
  })
  .strict();
export type SubtasksResponse = z.infer<typeof subtasksResponseSchema>;
