import { Router } from "express";
import {
  createTaskSchema,
  taskHistoryQuerySchema,
  taskListQuerySchema,
  taskStatsQuerySchema,
  updateTaskSchema,
  type CreateTaskInput,
  type TaskHistoryQuery,
  type TaskListQuery,
  type TaskStatsQuery,
  type UpdateTaskInput,
} from "@tasksight/shared";
import { param } from "../middleware/param";
import { requireAuth } from "../middleware/requireAuth";
import { requireRole } from "../middleware/requireRole";
import { validateBody } from "../middleware/validate";
import { validateQuery } from "../middleware/validateQuery";
import { listDeletedTasks, restoreTask } from "../modules/changes/deletedTasks";
import { getTaskHistory } from "../modules/changes/history";
import { undoChange } from "../modules/changes/undo";
import * as service from "../modules/tasks/service";
import { getTaskStats } from "../modules/tasks/stats";

export const taskRouter = Router();

taskRouter.get(
  "/workspaces/:workspaceId/tasks",
  requireAuth,
  requireRole("viewer"),
  validateQuery(taskListQuerySchema),
  async (req, res) => {
    const result = await service.list(param(req, "workspaceId"), req.valid?.query as TaskListQuery);
    res.status(200).json(result);
  },
);

taskRouter.post(
  "/workspaces/:workspaceId/tasks",
  requireAuth,
  requireRole("member"),
  validateBody(createTaskSchema),
  async (req, res) => {
    const task = await service.create(
      param(req, "workspaceId"),
      req.user!.id,
      req.valid?.body as CreateTaskInput,
    );
    res.status(201).json({ task });
  },
);

// Must stay above /tasks/:taskId, otherwise "stats" would be read as a task id.
taskRouter.get(
  "/workspaces/:workspaceId/tasks/stats",
  requireAuth,
  requireRole("viewer"),
  validateQuery(taskStatsQuerySchema),
  async (req, res) => {
    const { tz } = req.valid?.query as TaskStatsQuery;
    const result = await getTaskStats(param(req, "workspaceId"), tz);
    res.status(200).json(result);
  },
);

taskRouter.get(
  "/workspaces/:workspaceId/tasks/:taskId",
  requireAuth,
  requireRole("viewer"),
  async (req, res) => {
    const task = await service.getById(param(req, "workspaceId"), param(req, "taskId"));
    res.status(200).json({ task });
  },
);

taskRouter.get(
  "/workspaces/:workspaceId/tasks/:taskId/history",
  requireAuth,
  requireRole("viewer"),
  validateQuery(taskHistoryQuerySchema),
  async (req, res) => {
    const result = await getTaskHistory(
      param(req, "workspaceId"),
      param(req, "taskId"),
      req.valid?.query as TaskHistoryQuery,
    );
    res.status(200).json(result);
  },
);

taskRouter.patch(
  "/workspaces/:workspaceId/tasks/:taskId",
  requireAuth,
  requireRole("member"),
  validateBody(updateTaskSchema),
  async (req, res) => {
    const task = await service.update(
      param(req, "workspaceId"),
      param(req, "taskId"),
      req.user!.id,
      req.valid?.body as UpdateTaskInput,
    );
    res.status(200).json({ task });
  },
);

taskRouter.delete(
  "/workspaces/:workspaceId/tasks/:taskId",
  requireAuth,
  requireRole("member"),
  async (req, res) => {
    await service.remove(param(req, "workspaceId"), param(req, "taskId"), req.user!.id);
    res.status(204).end();
  },
);

taskRouter.post(
  "/workspaces/:workspaceId/changes/:changeId/undo",
  requireAuth,
  requireRole("member"),
  async (req, res) => {
    const result = await undoChange(
      param(req, "workspaceId"),
      req.user!.id,
      param(req, "changeId"),
    );
    res.status(200).json(result);
  },
);

taskRouter.get(
  "/workspaces/:workspaceId/deleted-tasks",
  requireAuth,
  requireRole("member"),
  async (req, res) => {
    res.status(200).json(await listDeletedTasks(param(req, "workspaceId")));
  },
);

taskRouter.post(
  "/workspaces/:workspaceId/deleted-tasks/:taskId/restore",
  requireAuth,
  requireRole("member"),
  async (req, res) => {
    const task = await restoreTask(param(req, "workspaceId"), req.user!.id, param(req, "taskId"));
    res.status(200).json({ task });
  },
);
