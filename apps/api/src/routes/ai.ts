import { Router } from "express";
import {
  aiUsageQuerySchema,
  agentApproveRequestSchema,
  agentProposeRequestSchema,
  askRequestSchema,
  parseTaskRequestSchema,
  subtasksRequestSchema,
  type AgentApproveRequest,
  type AgentProposeRequest,
  type AiUsageQuery,
  type AskRequest,
  type ParseTaskRequest,
  type SubtasksRequest,
} from "@tasksight/shared";
import { isObjectIdOrHexString } from "mongoose";
import { AppError } from "../errors/AppError";
import { requireAuth } from "../middleware/requireAuth";
import { validateBody } from "../middleware/validate";
import { validateQuery } from "../middleware/validateQuery";
import { getLlm } from "../llm";
import { WorkspaceMember } from "../models/WorkspaceMember";
import { getAiUsage } from "../modules/ai/usage";
import { parseTask } from "../modules/ai/parseTask";
import { answerAsk } from "../modules/ai/ask";
import { approveProposal, createProposal } from "../modules/ai/agent";
import { generateSubtasks } from "../modules/ai/subtasks";

export const aiRouter = Router();

aiRouter.get("/ai/usage", requireAuth, validateQuery(aiUsageQuerySchema), async (req, res) => {
  const input = req.valid?.query as AiUsageQuery;
  const userId = req.user!.id;
  const [usage, quota] = await Promise.all([
    getAiUsage(userId, input.days),
    getLlm().getUserQuota(userId),
  ]);
  res.status(200).json({ ...usage, quota });
});

aiRouter.post(
  "/ai/parse-task",
  requireAuth,
  validateBody(parseTaskRequestSchema),
  async (req, res) => {
    const input = req.valid?.body as ParseTaskRequest;
    if (input.workspaceId) {
      if (!isObjectIdOrHexString(input.workspaceId)) {
        throw new AppError("FORBIDDEN", "Not a member of this workspace");
      }
      const member = await WorkspaceMember.exists({
        workspaceId: input.workspaceId,
        userId: req.user!.id,
      });
      if (!member) throw new AppError("FORBIDDEN", "Not a member of this workspace");
    }
    const result = await parseTask(input, req.user!.id);
    res.status(200).json(result);
  },
);

aiRouter.post("/ai/ask", requireAuth, validateBody(askRequestSchema), async (req, res) => {
  const input = req.valid?.body as AskRequest;
  if (!isObjectIdOrHexString(input.workspaceId)) {
    throw new AppError("FORBIDDEN", "Not a member of this workspace");
  }
  const member = await WorkspaceMember.exists({
    workspaceId: input.workspaceId,
    userId: req.user!.id,
  });
  if (!member) throw new AppError("FORBIDDEN", "Not a member of this workspace");

  const result = await answerAsk(input, req.user!.id);
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  if (result.fromSample) res.setHeader("X-Ask-From-Sample", "true");
  res.status(200).send(result.text);
});

aiRouter.post(
  "/ai/subtasks",
  requireAuth,
  validateBody(subtasksRequestSchema),
  async (req, res) => {
    const input = req.valid?.body as SubtasksRequest;
    if (!isObjectIdOrHexString(input.workspaceId)) {
      throw new AppError("FORBIDDEN", "Not a member of this workspace");
    }
    const membership = await WorkspaceMember.findOne({
      workspaceId: input.workspaceId,
      userId: req.user!.id,
    });
    if (!membership || (membership.role !== "member" && membership.role !== "owner")) {
      throw new AppError("FORBIDDEN", "Insufficient role");
    }

    const result = await generateSubtasks(input, req.user!.id);
    res.status(200).json(result);
  },
);

async function assertAgentMemberRole(workspaceId: string, userId: string): Promise<void> {
  if (!isObjectIdOrHexString(workspaceId)) {
    throw new AppError("FORBIDDEN", "Not a member of this workspace");
  }
  const membership = await WorkspaceMember.findOne({ workspaceId, userId });
  if (!membership || (membership.role !== "member" && membership.role !== "owner")) {
    throw new AppError("FORBIDDEN", "Insufficient role");
  }
}

aiRouter.post(
  "/ai/agent/propose",
  requireAuth,
  validateBody(agentProposeRequestSchema),
  async (req, res) => {
    const input = req.valid?.body as AgentProposeRequest;
    await assertAgentMemberRole(input.workspaceId, req.user!.id);
    const proposal = await createProposal(input, req.user!.id);
    res.status(201).json(proposal);
  },
);

aiRouter.post(
  "/ai/agent/approve",
  requireAuth,
  validateBody(agentApproveRequestSchema),
  async (req, res) => {
    const input = req.valid?.body as AgentApproveRequest;
    const result = await approveProposal(input, req.user!.id);
    res.status(200).json(result);
  },
);
