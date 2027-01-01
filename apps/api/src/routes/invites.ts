import { Router } from "express";
import {
  createInviteSchema,
  inviteTokenSchema,
  type CreateInviteInput,
  type InviteTokenInput,
} from "@tasksight/shared";
import { objectIdParam, param } from "../middleware/param";
import { requireAuth } from "../middleware/requireAuth";
import { requireRole } from "../middleware/requireRole";
import { validateBody } from "../middleware/validate";
import * as service from "../modules/invites/service";

export const inviteRouter = Router();

inviteRouter.post(
  "/workspaces/:workspaceId/invites",
  requireAuth,
  requireRole("owner"),
  validateBody(createInviteSchema),
  async (req, res) => {
    const created = await service.createInvite(
      param(req, "workspaceId"),
      req.user!.id,
      req.valid?.body as CreateInviteInput,
    );
    res.status(201).json(created);
  },
);

inviteRouter.get(
  "/workspaces/:workspaceId/invites",
  requireAuth,
  requireRole("owner"),
  async (req, res) => {
    res.status(200).json({ invites: await service.listInvites(param(req, "workspaceId")) });
  },
);

inviteRouter.delete(
  "/workspaces/:workspaceId/invites/:inviteId",
  requireAuth,
  requireRole("owner"),
  async (req, res) => {
    await service.revokeInvite(param(req, "workspaceId"), objectIdParam(req, "inviteId"));
    res.status(204).end();
  },
);

// The token travels in the body, because request URLs are logged.
inviteRouter.post("/invites/preview", validateBody(inviteTokenSchema), async (req, res) => {
  res.status(200).json(await service.previewInvite((req.valid?.body as InviteTokenInput).token));
});

inviteRouter.post(
  "/invites/accept",
  requireAuth,
  validateBody(inviteTokenSchema),
  async (req, res) => {
    const { token } = req.valid?.body as InviteTokenInput;
    res.status(200).json({ workspace: await service.acceptInvite(token, req.user!.id) });
  },
);
