import type { User, WorkspaceRole } from "@tasksight/shared";

declare global {
  namespace Express {
    interface Request {
      valid?: { body?: unknown; query?: unknown; params?: unknown };
      /** Who a validly signed token belongs to. For counting requests, never for access. */
      tokenUserId?: string;
      sessionId?: string;
      user?: User;
      workspaceMember?: { role: WorkspaceRole };
    }
  }
}

export {};
