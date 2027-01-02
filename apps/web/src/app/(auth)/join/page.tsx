"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { acceptInviteResponseSchema, invitePreviewSchema } from "@tasksight/shared";
import { useAuth } from "@/lib/auth-context";
import { ApiError, fetchApi } from "@/lib/api";
import { clearInvite, pendingInvite, watchInvite } from "@/lib/invite-link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const ROLE_HELP = {
  member: "You will be able to see, add and change tasks.",
  viewer: "You will be able to see tasks, but not change them.",
};

function isGone(err: unknown): boolean {
  return err instanceof ApiError && err.code === "NOT_FOUND";
}

function unexpected(): ApiError {
  return new ApiError("INTERNAL", "Unexpected response from the server");
}

export default function JoinPage() {
  const router = useRouter();
  const { user, isLoading, logout, refreshWorkspaces } = useAuth();
  const token = useSyncExternalStore(watchInvite, pendingInvite, () => null);
  const [alreadyMember, setAlreadyMember] = useState(false);

  const preview = useQuery({
    queryKey: ["invite", token],
    queryFn: async () => {
      const raw = await fetchApi<unknown>("/invites/preview", {
        method: "POST",
        body: JSON.stringify({ token }),
      });
      const parsed = invitePreviewSchema.safeParse(raw);
      if (!parsed.success) throw unexpected();
      return parsed.data;
    },
    enabled: Boolean(token),
    retry: false,
  });

  const join = useMutation({
    mutationFn: async () => {
      const raw = await fetchApi<unknown>("/invites/accept", {
        method: "POST",
        body: JSON.stringify({ token }),
      });
      const parsed = acceptInviteResponseSchema.safeParse(raw);
      if (!parsed.success) throw unexpected();
      return parsed.data.workspace;
    },
    onSuccess: async (workspace) => {
      await refreshWorkspaces(workspace.id);
      router.push("/");
      clearInvite();
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === "CONFLICT") setAlreadyMember(true);
    },
  });

  function leavePage() {
    clearInvite();
    router.push("/");
  }

  if (isLoading || (token && preview.isPending)) {
    return <p className="text-center text-muted-foreground">Loading invite...</p>;
  }

  // While joining, the token is cleared just before the dashboard opens.
  if (join.isSuccess) {
    return <p className="text-center text-muted-foreground">Opening the workspace...</p>;
  }

  if (!token || isGone(preview.error) || isGone(join.error)) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">This invite does not work</CardTitle>
          <CardDescription>
            The link may have been used, cancelled or expired. Ask the person who sent it for a new
            one.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button className="w-full" variant="outline" onClick={leavePage}>
            Go to TaskSight
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!preview.data) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">Could not open the invite</CardTitle>
          <CardDescription role="alert">
            {preview.error instanceof ApiError ? preview.error.message : "Please try again."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            className="w-full"
            disabled={preview.isFetching}
            onClick={() => void preview.refetch()}
          >
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  const { workspaceName, inviterName, role, aiEnabled } = preview.data;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-2xl break-words">Join {workspaceName}</CardTitle>
        <CardDescription>
          {inviterName} invited you as a {role}. {ROLE_HELP[role]}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {aiEnabled && (
          <p className="rounded-lg border px-3 py-2 text-sm">
            <strong className="font-medium">AI is on in this workspace.</strong> Its tasks,
            including any you write, are sent to Google Gemini. Google may use them to improve its
            products, and people at Google may read them. Use made-up data only.
          </p>
        )}

        {!user && (
          <>
            <p className="text-sm text-muted-foreground">
              Sign in or create an account first. You will come back to this invite.
            </p>
            <Link href="/login" className={buttonVariants({ className: "w-full" })}>
              Sign in
            </Link>
            <Link
              href="/register"
              className={buttonVariants({ variant: "outline", className: "w-full" })}
            >
              Create an account
            </Link>
          </>
        )}

        {user && alreadyMember && (
          <>
            <p role="status" className="text-sm">
              You are already in this workspace. The invite was not used.
            </p>
            <Button className="w-full" onClick={leavePage}>
              Go to TaskSight
            </Button>
          </>
        )}

        {user && !alreadyMember && (
          <>
            <p className="text-sm text-muted-foreground">
              Members can see your name and email address ({user.email}).
            </p>
            {join.error && (
              <p role="alert" className="text-sm text-destructive">
                {join.error instanceof ApiError ? join.error.message : "Could not join"}
              </p>
            )}
            <Button className="w-full" disabled={join.isPending} onClick={() => join.mutate()}>
              {join.isPending ? "Joining..." : "Join workspace"}
            </Button>
            <Button
              className="w-full"
              variant="outline"
              disabled={join.isPending}
              onClick={leavePage}
            >
              No thanks
            </Button>
            <Button
              className="w-full"
              variant="ghost"
              disabled={join.isPending}
              onClick={() => void logout()}
            >
              Use a different account
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
