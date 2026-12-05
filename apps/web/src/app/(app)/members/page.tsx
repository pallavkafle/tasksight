"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  WORKSPACE_ROLES,
  addMemberSchema,
  createWorkspaceSchema,
  workspaceRoleSchema,
  type WorkspaceRole,
} from "@tasksight/shared";
import { useAuth } from "@/lib/auth-context";
import { ApiError, fetchApi } from "@/lib/api";
import { useWorkspaceDetail } from "@/lib/use-workspace-detail";
import { PageShell } from "@/components/page-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/select";

const ROLE_OPTIONS = WORKSPACE_ROLES.map((r) => ({
  value: r,
  label: r.charAt(0).toUpperCase() + r.slice(1),
}));

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

export default function MembersPage() {
  const { user, workspaces, workspaceId, refreshWorkspaces } = useAuth();
  const queryClient = useQueryClient();
  const { members, role, isLoading, error } = useWorkspaceDetail();

  const [newName, setNewName] = useState("");
  const [newNameError, setNewNameError] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>("member");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: (name: string) =>
      fetchApi<{ workspace: { id: string } }>("/workspaces", {
        method: "POST",
        body: JSON.stringify({ name }),
      }),
    onSuccess: async (res) => {
      setNewName("");
      setNewNameError(null);
      await refreshWorkspaces(res.workspace.id);
    },
    onError: (err) => setNewNameError(errorMessage(err, "Could not create the workspace")),
  });

  const inviteMutation = useMutation({
    mutationFn: (input: { email: string; role: WorkspaceRole }) =>
      fetchApi(`/workspaces/${workspaceId}/members`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace", workspaceId] });
      setInviteEmail("");
      setInviteError(null);
    },
    onError: (err) => setInviteError(errorMessage(err, "Failed to invite member")),
  });

  const roleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: WorkspaceRole }) =>
      fetchApi(`/workspaces/${workspaceId}/members/${userId}`, {
        method: "PATCH",
        body: JSON.stringify({ role }),
      }),
    onSuccess: () => {
      setActionError(null);
      queryClient.invalidateQueries({ queryKey: ["workspace", workspaceId] });
    },
    onError: (err) => setActionError(errorMessage(err, "Could not change the role")),
  });

  const removeMutation = useMutation({
    mutationFn: (userId: string) =>
      fetchApi(`/workspaces/${workspaceId}/members/${userId}`, { method: "DELETE" }),
    onSuccess: () => {
      setActionError(null);
      setConfirmingId(null);
      queryClient.invalidateQueries({ queryKey: ["workspace", workspaceId] });
      queryClient.invalidateQueries({ queryKey: ["tasks", workspaceId] });
    },
    onError: (err) => setActionError(errorMessage(err, "Could not remove the member")),
  });

  const leaveMutation = useMutation({
    mutationFn: () => fetchApi(`/workspaces/${workspaceId}/leave`, { method: "DELETE" }),
    onSuccess: async () => {
      setActionError(null);
      setConfirmingId(null);
      await refreshWorkspaces();
    },
    onError: (err) => setActionError(errorMessage(err, "Could not leave the workspace")),
  });

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const parsed = createWorkspaceSchema.safeParse({ name: newName });
    if (!parsed.success) {
      setNewNameError(parsed.error.issues[0]?.message ?? "Invalid name");
      return;
    }
    setNewNameError(null);
    createMutation.mutate(parsed.data.name);
  }

  function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    const parsed = addMemberSchema.safeParse({ email: inviteEmail, role: inviteRole });
    if (!parsed.success) {
      setInviteError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }
    setInviteError(null);
    inviteMutation.mutate(parsed.data);
  }

  const isOwner = role === "owner";
  const ownerCount = members.filter((m) => m.role === "owner").length;
  const currentName = workspaces.find((w) => w.id === workspaceId)?.name;

  return (
    <PageShell title="Members" description={currentName ?? "Manage who has access to a workspace."}>
      {!workspaceId && (
        <p className="text-sm text-muted-foreground">
          You are not in a workspace yet. Create one below.
        </p>
      )}

      {workspaceId && isLoading && (
        <p className="text-sm text-muted-foreground">Loading members...</p>
      )}
      {workspaceId && error && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(error, "Could not load members")}
        </p>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-3">
        {workspaceId && !isLoading && (
          <Card size="sm" className="lg:col-span-2">
            <CardHeader>
              <CardTitle>
                People{" "}
                <span className="font-normal text-muted-foreground tabular-nums">
                  {members.length}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {actionError && (
                <p role="alert" className="mb-2 text-sm text-destructive">
                  {actionError}
                </p>
              )}
              <ul className="-my-1 divide-y">
                {members.map((m) => {
                  const isSelf = m.userId === user?.id;
                  const isLastOwner = m.role === "owner" && ownerCount <= 1;
                  const confirming = confirmingId === m.userId;
                  return (
                    <li
                      key={m.userId}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          aria-hidden="true"
                          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
                        >
                          {m.name.charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0 leading-tight">
                          <p className="truncate text-[13px] font-medium">
                            {m.name}
                            {isSelf && (
                              <span className="font-normal text-muted-foreground"> (you)</span>
                            )}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">{m.email}</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {isOwner ? (
                          <Select
                            ariaLabel={`Role for ${m.name}`}
                            className="w-28"
                            value={m.role}
                            options={ROLE_OPTIONS}
                            disabled={roleMutation.isPending || (isSelf && isLastOwner)}
                            onValueChange={(v) => {
                              const r = workspaceRoleSchema.safeParse(v);
                              if (r.success)
                                roleMutation.mutate({ userId: m.userId, role: r.data });
                            }}
                          />
                        ) : (
                          <Badge
                            variant={m.role === "owner" ? "default" : "secondary"}
                            className="capitalize"
                          >
                            {m.role}
                          </Badge>
                        )}

                        {isOwner && !isSelf && !confirming && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setConfirmingId(m.userId)}
                          >
                            Remove
                          </Button>
                        )}
                        {isSelf && !isLastOwner && !confirming && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setConfirmingId(m.userId)}
                          >
                            Leave
                          </Button>
                        )}
                        {isSelf && isLastOwner && (
                          <span className="text-xs text-muted-foreground">Last owner</span>
                        )}
                        {confirming && (
                          <>
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={removeMutation.isPending || leaveMutation.isPending}
                              onClick={() =>
                                isSelf ? leaveMutation.mutate() : removeMutation.mutate(m.userId)
                              }
                            >
                              {isSelf ? "Confirm leave" : "Confirm remove"}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setConfirmingId(null)}
                            >
                              Cancel
                            </Button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>
        )}

        <div
          className={
            workspaceId ? "space-y-4 lg:col-start-3" : "space-y-4 lg:col-span-3 lg:max-w-md"
          }
        >
          {workspaceId && isOwner && (
            <Card size="sm">
              <CardHeader>
                <CardTitle>Invite a teammate</CardTitle>
                <CardDescription>They need an existing TaskSight account.</CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleInvite} className="space-y-2" noValidate>
                  <Input
                    placeholder="colleague@example.com"
                    type="email"
                    aria-label="Email to invite"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    aria-invalid={Boolean(inviteError)}
                  />
                  <div className="flex gap-2">
                    <Select
                      ariaLabel="Role for the invited person"
                      className="flex-1"
                      value={inviteRole}
                      options={ROLE_OPTIONS}
                      onValueChange={(v) => {
                        const r = workspaceRoleSchema.safeParse(v);
                        if (r.success) setInviteRole(r.data);
                      }}
                    />
                    <Button type="submit" disabled={inviteMutation.isPending}>
                      {inviteMutation.isPending ? "Sending..." : "Invite"}
                    </Button>
                  </div>
                </form>
                {inviteError && (
                  <p role="alert" className="mt-2 text-sm text-destructive">
                    {inviteError}
                  </p>
                )}
              </CardContent>
            </Card>
          )}

          <Card size="sm">
            <CardHeader>
              <CardTitle>New workspace</CardTitle>
              <CardDescription>You will be its owner and can invite people.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreate} className="space-y-2" noValidate>
                <Label htmlFor="workspace-name" className="sr-only">
                  Workspace name
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="workspace-name"
                    placeholder="Workspace name"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    aria-invalid={Boolean(newNameError)}
                  />
                  <Button type="submit" disabled={createMutation.isPending}>
                    {createMutation.isPending ? "Creating..." : "Create"}
                  </Button>
                </div>
                {newNameError && (
                  <p role="alert" className="text-sm text-destructive">
                    {newNameError}
                  </p>
                )}
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </PageShell>
  );
}
