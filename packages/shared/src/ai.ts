import { z } from "zod";
import { tzSchema } from "./parse-task";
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
    embedLimit: z.number().int().nonnegative(),
    embedUsedToday: z.number().int().nonnegative(),
    resetsAt: z.string().datetime(),
  }),
});
export type AiUsageResponse = z.infer<typeof aiUsageResponseSchema>;

export const askRequestSchema = z
  .object({
    question: z.string().trim().min(1).max(500),
    workspaceId: z.string().min(1),
    tz: tzSchema,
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

export const AGENT_MAX_ACTIONS = 10;
export const AGENT_ACTION_TOOLS = ["generate_subtasks", "reschedule_overdue"] as const;
export const agentActionToolSchema = z.enum(AGENT_ACTION_TOOLS);

const uniqueTaskIdsSchema = z
  .array(z.string().min(1))
  .min(1)
  .max(AGENT_MAX_ACTIONS)
  .refine((taskIds) => new Set(taskIds).size === taskIds.length, "Task IDs must be unique");

export const agentProposeRequestSchema = z
  .object({
    workspaceId: z.string().min(1),
    taskIds: uniqueTaskIdsSchema,
  })
  .strict();
export type AgentProposeRequest = z.infer<typeof agentProposeRequestSchema>;

export const agentActionSchema = z
  .object({
    id: z.string().uuid(),
    taskId: z.string(),
    tool: agentActionToolSchema,
    description: z.string(),
    taskTitle: z.string(),
    before: z.string(),
    after: z.string(),
  })
  .strict();
export type AgentAction = z.infer<typeof agentActionSchema>;

export const agentProposalResponseSchema = z
  .object({
    proposal: z.object({
      id: z.string(),
      actions: z.array(agentActionSchema).min(1).max(AGENT_MAX_ACTIONS),
      expiresAt: z.string().datetime(),
    }),
    idempotencyKey: z.string().uuid(),
  })
  .strict();
export type AgentProposalResponse = z.infer<typeof agentProposalResponseSchema>;

export const agentApproveRequestSchema = z
  .object({
    proposalId: z.string().min(1),
    idempotencyKey: z.string().uuid(),
  })
  .strict();
export type AgentApproveRequest = z.infer<typeof agentApproveRequestSchema>;

export const agentApproveResponseSchema = z.discriminatedUnion("alreadyApproved", [
  z.object({ alreadyApproved: z.literal(true) }).strict(),
  z
    .object({
      alreadyApproved: z.literal(false),
      appliedActionIds: z.array(z.string().uuid()),
      staleActionIds: z.array(z.string().uuid()),
    })
    .strict(),
]);
export type AgentApproveResponse = z.infer<typeof agentApproveResponseSchema>;
