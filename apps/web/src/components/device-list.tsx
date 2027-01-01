"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { sessionListSchema } from "@tasksight/shared";
import { ApiError, fetchApi } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const QUERY_KEY = ["sessions"];

function messageOf(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function DeviceList() {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  const {
    data,
    isLoading,
    error: loadError,
  } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const parsed = sessionListSchema.safeParse(await fetchApi<unknown>("/auth/sessions"));
      if (!parsed.success) throw new ApiError("INTERNAL", "Unexpected response from the server");
      return parsed.data.sessions;
    },
    staleTime: 0,
  });

  const options = {
    onSuccess: () => setError(null),
    onError: (err: unknown) => setError(messageOf(err, "Could not sign out the device")),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: QUERY_KEY }),
  };
  const endOne = useMutation({
    mutationFn: (id: string) => fetchApi(`/auth/sessions/${id}`, { method: "DELETE" }),
    ...options,
  });
  const endOthers = useMutation({
    mutationFn: () => fetchApi("/auth/sessions/revoke-others", { method: "POST" }),
    ...options,
  });
  const busy = endOne.isPending || endOthers.isPending;

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Signed-in devices</CardTitle>
        <CardDescription>
          If you do not recognise a device, sign it out. A device is signed out after 14 days
          without use.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading && <p className="text-sm text-muted-foreground">Loading devices...</p>}
        {(error || loadError) && (
          <p role="alert" className="mb-2 text-sm text-destructive">
            {error ?? messageOf(loadError, "Could not load your devices")}
          </p>
        )}
        {data && (
          <ul className="-my-1 divide-y">
            {data.map((session) => (
              <li
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <div className="min-w-0 leading-tight">
                  <p className="text-[13px] font-medium">{session.device}</p>
                  <p className="text-xs text-muted-foreground">
                    Signed in {when(session.createdAt)}, last active {when(session.lastUsedAt)}
                  </p>
                </div>
                {session.current ? (
                  <Badge variant="secondary">This device</Badge>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Sign out ${session.device}`}
                    disabled={busy}
                    onClick={() => endOne.mutate(session.id)}
                  >
                    Sign out
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {data && data.length > 1 && (
          <Button
            className="mt-3"
            variant="outline"
            disabled={busy}
            onClick={() => endOthers.mutate()}
          >
            Sign out everywhere else
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
