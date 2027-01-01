"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  INVITE_ROLES,
  createInviteResponseSchema,
  createInviteSchema,
  inviteListSchema,
  inviteRoleSchema,
  type CreateInviteInput,
  type InviteRole,
} from "@tasksight/shared";
import { ApiError, fetchApi } from "@/lib/api";
import { inviteLink } from "@/lib/invite-link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

const ROLE_OPTIONS = INVITE_ROLES.map((role) => ({
  value: role,
  label: role.charAt(0).toUpperCase() + role.slice(1),
}));

function messageOf(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

function NewLink({ link, onDone }: { link: string; onDone: () => void }) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  return (
    <div className="mt-3 space-y-2 rounded-lg border bg-muted/40 p-3">
      <p className="text-sm font-medium">Send this link to one person</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          readOnly
          aria-label="Invite link"
          value={link}
          onFocus={(e) => e.currentTarget.select()}
        />
        <Button type="button" onClick={() => void copy()}>
          {copyState === "copied" ? "Copied" : "Copy"}
        </Button>
        <Button type="button" variant="outline" onClick={onDone}>
          Done
        </Button>
      </div>
      <p role="status" className="text-xs text-muted-foreground">
        {copyState === "failed"
          ? "Could not copy. Select the link and copy it yourself."
          : "You cannot see this link again later. It works once, for 7 days, for anyone who has it."}
      </p>
    </div>
  );
}

export function InviteLinks({ workspaceId }: { workspaceId: string }) {
  const queryClient = useQueryClient();
  const [role, setRole] = useState<InviteRole>("member");
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [newLink, setNewLink] = useState<{ id: string; url: string } | null>(null);
  const queryKey = ["invites", workspaceId];

  const invites = useQuery({
    queryKey,
    queryFn: async () => {
      const raw = await fetchApi<unknown>(`/workspaces/${workspaceId}/invites`);
      const parsed = inviteListSchema.safeParse(raw);
      if (!parsed.success) throw new ApiError("INTERNAL", "Unexpected response from the server");
      return parsed.data.invites;
    },
  });

  const create = useMutation({
    mutationFn: async (input: CreateInviteInput) => {
      const raw = await fetchApi<unknown>(`/workspaces/${workspaceId}/invites`, {
        method: "POST",
        body: JSON.stringify(input),
      });
      const parsed = createInviteResponseSchema.safeParse(raw);
      if (!parsed.success) throw new ApiError("INTERNAL", "Unexpected response from the server");
      return parsed.data;
    },
    onSuccess: ({ invite, token }) => {
      setNewLink({ id: invite.id, url: inviteLink(window.location.origin, token) });
      setLabel("");
      setError(null);
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (err) => setError(messageOf(err, "Could not create the link")),
  });

  const revoke = useMutation({
    mutationFn: (id: string) =>
      fetchApi(`/workspaces/${workspaceId}/invites/${id}`, { method: "DELETE" }),
    onSuccess: (_result, id) => {
      setError(null);
      if (newLink?.id === id) setNewLink(null);
    },
    onError: (err) => setError(messageOf(err, "Could not cancel the link")),
    onSettled: () => void queryClient.invalidateQueries({ queryKey }),
  });

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const parsed = createInviteSchema.safeParse({ role, label: label || undefined });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }
    create.mutate(parsed.data);
  }

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Invite someone</CardTitle>
        <CardDescription>
          Create a link and send it yourself. The person joins only if they accept.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleCreate} className="flex flex-col gap-2 sm:flex-row" noValidate>
          <Input
            placeholder="Note for you, for example: for Asha (optional)"
            aria-label="Note for this invite (optional)"
            value={label}
            maxLength={60}
            onChange={(e) => setLabel(e.target.value)}
          />
          <Select
            ariaLabel="Role for the invited person"
            className="sm:w-32"
            value={role}
            options={ROLE_OPTIONS}
            onValueChange={(v) => {
              const parsed = inviteRoleSchema.safeParse(v);
              if (parsed.success) setRole(parsed.data);
            }}
          />
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? "Creating..." : "Create link"}
          </Button>
        </form>

        {error && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {error}
          </p>
        )}
        {newLink && <NewLink key={newLink.id} link={newLink.url} onDone={() => setNewLink(null)} />}

        {invites.error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {messageOf(invites.error, "Could not load the open links")}
          </p>
        )}
        {invites.data && invites.data.length > 0 && (
          <>
            <h3 className="mt-4 text-sm font-medium">Open links</h3>
            <ul className="divide-y">
              {invites.data.map((invite) => (
                <li key={invite.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0 leading-tight">
                    <p className="truncate text-[13px] font-medium">{invite.label ?? "No note"}</p>
                    <p className="text-xs text-muted-foreground">
                      <span className="capitalize">{invite.role}</span>, expires{" "}
                      {new Date(invite.expiresAt).toLocaleDateString()}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Cancel invite: ${invite.label ?? "no note"}`}
                    disabled={revoke.isPending}
                    onClick={() => revoke.mutate(invite.id)}
                  >
                    Cancel link
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}
