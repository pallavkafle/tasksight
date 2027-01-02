"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  RESTORE_DAYS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  SUBTASK_MAX,
  agentProposalResponseSchema,
  createTaskSchema,
  taskChangeFieldSchema,
  taskPrioritySchema,
  taskResponseSchema,
  taskStatusSchema,
  updateTaskSchema,
  type AgentApproveResponse,
  type AgentProposalResponse,
  type Subtask,
  type Task,
  type TaskChangeField,
  type TaskPriority,
  type TaskStatus,
} from "@tasksight/shared";
import { useAuth } from "@/lib/auth-context";
import { ApiError, fetchApi } from "@/lib/api";
import { describeApproval } from "@/lib/agent-approval";
import { mergeSubtasks } from "@/lib/subtasks";
import { changedValues, rebaseValues, taskValues, type TaskValues } from "@/lib/task-edit";
import { describeValue } from "@/lib/task-history";
import { PRIORITY_LABELS, STATUS_LABELS } from "@/lib/task-labels";
import { useAiAccess } from "@/lib/use-ai-access";
import { useWorkspaceDetail } from "@/lib/use-workspace-detail";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AiHint } from "@/components/ai-gate";
import { ConflictNote } from "@/components/conflict-note";
import { SubtaskEditor } from "@/components/subtask-editor";
import { SubtaskSuggestions } from "@/components/subtask-suggestions";
import { TaskHistory } from "@/components/task-history";
import { DiffView } from "@/components/agent-diff-view";
import { Bot } from "lucide-react";
import { selectClass as baseSelectClass } from "@/components/ui/select-class";

const selectClass = `${baseSelectClass} w-full`;

type TaskDialogInitialValues = {
  title?: string;
  priority?: TaskPriority;
  dueDate?: string | null;
  labels?: string[];
};

function parseLabels(text: string): string[] {
  const seen = new Set<string>();
  for (const part of text.split(",")) {
    const label = part.trim();
    if (label) seen.add(label);
  }
  return Array.from(seen);
}

// The fields that were changed elsewhere while the person was editing them, and the saved task.
interface Conflict {
  fields: TaskChangeField[];
  latest: Task;
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="text-sm text-destructive">
      {message}
    </p>
  );
}

function TaskForm({
  task,
  readOnly,
  initialValues,
  notice,
  onSaved,
  onClose,
}: {
  task: Task | null;
  readOnly: boolean;
  initialValues?: TaskDialogInitialValues;
  notice?: string;
  onSaved?: () => void;
  onClose: () => void;
}) {
  const { workspaceId } = useAuth();
  const { members } = useWorkspaceDetail();
  const { access, noteRefusal } = useAiAccess();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState(task ? task.title : (initialValues?.title ?? ""));
  const [description, setDescription] = useState(task?.description ?? "");
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? "todo");
  const [priority, setPriority] = useState<TaskPriority>(
    task ? task.priority : (initialValues?.priority ?? "medium"),
  );
  const [dueDate, setDueDate] = useState(
    task ? (task.dueDate?.slice(0, 10) ?? "") : (initialValues?.dueDate?.slice(0, 10) ?? ""),
  );
  const [labelsText, setLabelsText] = useState(
    task ? task.labels.join(", ") : (initialValues?.labels ?? []).join(", "),
  );
  const [assigneeId, setAssigneeId] = useState(task?.assigneeId ?? "");
  const [subtasks, setSubtasks] = useState<Subtask[]>(task?.subtasks ?? []);
  // The version that the edits in this form started from.
  const [base, setBase] = useState(task);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [proposal, setProposal] = useState<AgentProposalResponse | null>(null);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [approvalMessage, setApprovalMessage] = useState<string | null>(null);

  function applyApiError(err: unknown, fallback: string) {
    if (err instanceof ApiError) {
      const next: Record<string, string> = {};
      for (const d of err.details ?? []) {
        const key = d.path.split(".")[0] ?? "";
        if (key && !next[key]) next[key] = d.message;
      }
      setFieldErrors(next);
      setFormError(Object.keys(next).length > 0 ? null : err.message);
    } else {
      setFormError(fallback);
    }
  }

  function showValues(values: Partial<TaskValues>) {
    if (values.title !== undefined) setTitle(values.title);
    if (values.description !== undefined) setDescription(values.description);
    if (values.status !== undefined) setStatus(values.status);
    if (values.priority !== undefined) setPriority(values.priority);
    if (values.dueDate !== undefined) setDueDate(values.dueDate?.slice(0, 10) ?? "");
    if (values.labels !== undefined) setLabelsText(values.labels.join(", "));
    if (values.assigneeId !== undefined) setAssigneeId(values.assigneeId ?? "");
    if (values.subtasks !== undefined) setSubtasks(values.subtasks);
  }

  function formValues(): TaskValues {
    return {
      title,
      description,
      status,
      priority,
      dueDate: dueDate ? `${dueDate}T12:00:00.000Z` : null,
      labels: parseLabels(labelsText),
      assigneeId: assigneeId || null,
      subtasks,
    };
  }

  // Shows the task as it is now and keeps what the person has edited but not saved.
  function showLatest(base: Task, edited: TaskValues, latest: Task) {
    showValues(rebaseValues(taskValues(base), edited, taskValues(latest)));
    setBase(latest);
  }

  async function saveEdit(base: Task, edited: TaskValues): Promise<Conflict | null> {
    const changes = changedValues(taskValues(base), edited);
    if (Object.keys(changes).length === 0) return null;
    const url = `/workspaces/${workspaceId}/tasks/${base.id}`;
    try {
      await fetchApi<unknown>(url, {
        method: "PATCH",
        body: JSON.stringify({ ...changes, baseVersion: base.version }),
      });
      return null;
    } catch (err) {
      if (!(err instanceof ApiError) || err.code !== "CONFLICT") throw err;
      const parsed = taskResponseSchema.safeParse(await fetchApi<unknown>(url));
      if (!parsed.success) throw err;
      const fields = (err.details ?? []).flatMap(({ path }) => {
        const field = taskChangeFieldSchema.safeParse(path);
        return field.success ? [field.data] : [];
      });
      return { fields, latest: parsed.data.task };
    }
  }

  const saveMutation = useMutation({
    mutationFn: async (values: TaskValues) => {
      if (base) return saveEdit(base, values);
      await fetchApi<unknown>(`/workspaces/${workspaceId}/tasks`, {
        method: "POST",
        body: JSON.stringify(values),
      });
      return null;
    },
    onSuccess: (found, values) => {
      queryClient.invalidateQueries({ queryKey: ["tasks", workspaceId] });
      if (base && found) {
        // Keep the person's own edits, show the latest for everything else and let them decide.
        showLatest(base, values, found.latest);
        setConflict(found);
        return;
      }
      onSaved?.();
      onClose();
    },
    onError: (err) => applyApiError(err, "Could not save the task"),
  });

  const deleteMutation = useMutation({
    mutationFn: () =>
      fetchApi<unknown>(`/workspaces/${workspaceId}/tasks/${task?.id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tasks", workspaceId] });
      onClose();
    },
    onError: (err) => applyApiError(err, "Could not delete the task"),
  });

  const proposeMutation = useMutation({
    mutationFn: async (savedTask: Task) => {
      if (!workspaceId) throw new ApiError("VALIDATION_ERROR", "Select a workspace first");
      const response = await fetchApi<unknown>("/ai/agent/propose", {
        method: "POST",
        body: JSON.stringify({ workspaceId, taskIds: [savedTask.id] }),
      });
      const parsed = agentProposalResponseSchema.safeParse(response);
      if (!parsed.success) {
        throw new ApiError("INTERNAL", "The server returned an invalid proposal");
      }
      return parsed.data;
    },
    onSuccess: (data) => {
      setProposal(data);
      setApprovalMessage(null);
    },
    onError: (err) => {
      noteRefusal(err);
      setAgentError(err instanceof ApiError ? err.message : "Could not generate proposal");
    },
  });

  const approveMutation = useMutation({
    mutationFn: (serverProposal: AgentProposalResponse) =>
      fetchApi<AgentApproveResponse>("/ai/agent/approve", {
        method: "POST",
        body: JSON.stringify({
          proposalId: serverProposal.proposal.id,
          idempotencyKey: serverProposal.idempotencyKey,
        }),
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["tasks", workspaceId] });
      setAgentError(null);
      setApprovalMessage(describeApproval(result).message);
    },
    onError: (err) => setAgentError(err instanceof ApiError ? err.message : "Failed to approve"),
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (readOnly) return;

    const payload = formValues();

    const parsed = task ? updateTaskSchema.safeParse(payload) : createTaskSchema.safeParse(payload);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !next[key]) next[key] = issue.message;
      }
      setFieldErrors(next);
      setFormError(null);
      return;
    }

    setFieldErrors({});
    setFormError(null);
    setConflict(null);
    saveMutation.mutate(payload);
  }

  const heading = readOnly ? "Task details" : task ? "Edit task" : "Create task";
  const intro = readOnly
    ? "You have view-only access, so nothing here can be changed."
    : task
      ? "Change any field and save."
      : "Add a new task to your board.";

  const names = new Map(members.map((member) => [member.userId, member.name]));
  function conflictNote(field: TaskChangeField) {
    if (!conflict?.fields.includes(field)) return null;
    const { fields, latest } = conflict;
    return (
      <ConflictNote
        theirs={describeValue(field, latest[field], names)}
        onUse={() => {
          showValues({ [field]: latest[field] });
          const left = fields.filter((other) => other !== field);
          setConflict(left.length > 0 ? { fields: left, latest } : null);
        }}
      />
    );
  }

  const assigneeKnown = !assigneeId || members.some((m) => m.userId === assigneeId);

  if (proposal) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Review proposed changes</DialogTitle>
          <DialogDescription>Review the suggested changes before approving them.</DialogDescription>
        </DialogHeader>
        {approvalMessage && (
          <p role="status" className="mb-3 rounded-md bg-primary/10 px-3 py-2 text-sm text-primary">
            {approvalMessage}
          </p>
        )}
        <DiffView
          proposal={proposal.proposal}
          onApprove={() => {
            setAgentError(null);
            approveMutation.mutate(proposal);
          }}
          onReject={() => {
            setProposal(null);
            setAgentError(null);
            setApprovalMessage(null);
          }}
          isApproving={approveMutation.isPending}
          error={agentError}
        />
      </>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <DialogHeader>
        <DialogTitle>{heading}</DialogTitle>
        <DialogDescription>{notice ?? intro}</DialogDescription>
      </DialogHeader>

      <div className="space-y-2">
        <Label htmlFor="task-title">Title</Label>
        <Input
          id="task-title"
          value={title}
          readOnly={readOnly}
          placeholder="e.g. Fix login bug"
          aria-invalid={Boolean(fieldErrors.title)}
          aria-describedby={fieldErrors.title ? "task-title-error" : undefined}
          onChange={(e) => setTitle(e.target.value)}
        />
        <FieldError id="task-title-error" message={fieldErrors.title} />
        {conflictNote("title")}
      </div>

      <div className="space-y-2">
        <Label htmlFor="task-description">Description</Label>
        <Textarea
          id="task-description"
          value={description}
          readOnly={readOnly}
          placeholder="Add more details..."
          aria-invalid={Boolean(fieldErrors.description)}
          aria-describedby={fieldErrors.description ? "task-description-error" : undefined}
          onChange={(e) => setDescription(e.target.value)}
        />
        <FieldError id="task-description-error" message={fieldErrors.description} />
        {conflictNote("description")}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="task-status">Status</Label>
          <select
            id="task-status"
            value={status}
            disabled={readOnly}
            className={selectClass}
            onChange={(e) => {
              const r = taskStatusSchema.safeParse(e.target.value);
              if (r.success) setStatus(r.data);
            }}
          >
            {TASK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
          <FieldError id="task-status-error" message={fieldErrors.status} />
          {conflictNote("status")}
        </div>

        <div className="space-y-2">
          <Label htmlFor="task-priority">Priority</Label>
          <select
            id="task-priority"
            value={priority}
            disabled={readOnly}
            className={selectClass}
            onChange={(e) => {
              const r = taskPrioritySchema.safeParse(e.target.value);
              if (r.success) setPriority(r.data);
            }}
          >
            {TASK_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </select>
          <FieldError id="task-priority-error" message={fieldErrors.priority} />
          {conflictNote("priority")}
        </div>

        <div className="space-y-2">
          <Label htmlFor="task-due">Due date</Label>
          <Input
            id="task-due"
            type="date"
            value={dueDate}
            disabled={readOnly}
            aria-invalid={Boolean(fieldErrors.dueDate)}
            aria-describedby={fieldErrors.dueDate ? "task-due-error" : undefined}
            onChange={(e) => setDueDate(e.target.value)}
          />
          <FieldError id="task-due-error" message={fieldErrors.dueDate} />
          {conflictNote("dueDate")}
        </div>

        <div className="space-y-2">
          <Label htmlFor="task-assignee">Assignee</Label>
          <select
            id="task-assignee"
            value={assigneeId}
            disabled={readOnly}
            className={selectClass}
            onChange={(e) => setAssigneeId(e.target.value)}
          >
            <option value="">Unassigned</option>
            {!assigneeKnown && <option value={assigneeId}>Former member</option>}
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </select>
          <FieldError id="task-assignee-error" message={fieldErrors.assigneeId} />
          {conflictNote("assigneeId")}
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="task-labels">Labels</Label>
        <Input
          id="task-labels"
          value={labelsText}
          readOnly={readOnly}
          placeholder="bug, urgent"
          aria-invalid={Boolean(fieldErrors.labels)}
          aria-describedby={fieldErrors.labels ? "task-labels-error" : "task-labels-help"}
          onChange={(e) => setLabelsText(e.target.value)}
        />
        <p id="task-labels-help" className="text-xs text-muted-foreground">
          Separate with commas (up to 20 labels).
        </p>
        <FieldError id="task-labels-error" message={fieldErrors.labels} />
        {conflictNote("labels")}
      </div>

      <SubtaskEditor
        value={subtasks}
        onChange={setSubtasks}
        readOnly={readOnly}
        error={fieldErrors.subtasks}
      />
      {conflictNote("subtasks")}
      {task && !readOnly && access !== "ready" && <AiHint access={access} />}
      {task && !readOnly && workspaceId && access === "ready" && (
        <SubtaskSuggestions
          workspaceId={workspaceId}
          taskId={task.id}
          existingCount={subtasks.length}
          onAdd={(titles) => setSubtasks((current) => mergeSubtasks(current, titles, SUBTASK_MAX))}
        />
      )}

      {conflict && (
        <p role="alert" className="rounded-md border border-coral bg-muted px-3 py-2 text-sm">
          This task was changed while you were editing it, and nothing of yours is saved yet. Check
          the marked fields. Saving again keeps what you see in the form.
        </p>
      )}

      {formError && (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {formError}
        </p>
      )}

      {agentError && !proposal && (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {agentError}
        </p>
      )}

      {confirmDelete && (
        <p role="status" className="text-sm text-muted-foreground">
          You can restore it for {RESTORE_DAYS} days under Recently deleted on the board.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <div>
          {task && !readOnly && !confirmDelete && (
            <Button type="button" variant="destructive" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          )}
          {task && !readOnly && confirmDelete && (
            <span className="flex items-center gap-2">
              <Button
                type="button"
                variant="destructive"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate()}
              >
                {deleteMutation.isPending ? "Deleting..." : "Confirm delete"}
              </Button>
              <Button type="button" variant="outline" onClick={() => setConfirmDelete(false)}>
                Keep
              </Button>
            </span>
          )}
        </div>
        <div className="flex gap-2">
          {task && !readOnly && access === "ready" && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setAgentError(null);
                setApprovalMessage(null);
                if (task) proposeMutation.mutate(task);
              }}
              disabled={proposeMutation.isPending}
            >
              <Bot className="mr-2 h-4 w-4" />
              {proposeMutation.isPending ? "Thinking..." : "Ask Agent"}
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            {readOnly ? "Close" : "Cancel"}
          </Button>
          {!readOnly && (
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Saving..." : task ? "Save changes" : "Create task"}
            </Button>
          )}
        </div>
      </div>
      {base && workspaceId && (
        <TaskHistory
          workspaceId={workspaceId}
          taskId={base.id}
          readOnly={readOnly}
          onUndone={(latest) => {
            showLatest(base, formValues(), latest);
            setConflict(conflict && { ...conflict, latest });
          }}
        />
      )}
    </form>
  );
}

export function TaskDialog({
  open,
  onOpenChange,
  task,
  readOnly,
  initialValues,
  notice,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: Task | null;
  readOnly: boolean;
  initialValues?: TaskDialogInitialValues;
  notice?: string;
  onSaved?: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <TaskForm
          key={task?.id ?? `new:${initialValues?.title ?? ""}`}
          task={task}
          readOnly={readOnly}
          initialValues={initialValues}
          notice={notice}
          onSaved={onSaved}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
