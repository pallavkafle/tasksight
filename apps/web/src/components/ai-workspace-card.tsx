"use client";

import { AiNotice } from "@/components/ai-notice";
import { ApiError } from "@/lib/api";
import { useAiAccess, useSetAiConsent, useSetWorkspaceAi } from "@/lib/use-ai-access";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** Whether this workspace uses AI. Everyone can see it, and owners can change it. */
export function AiWorkspaceCard() {
  const { aiEnabled, hasAgreed, role } = useAiAccess();
  const setConsent = useSetAiConsent();
  const setWorkspaceAi = useSetWorkspaceAi();
  const isOwner = role === "owner";
  const isPending = setConsent.isPending || setWorkspaceAi.isPending;
  const error = setConsent.error ?? setWorkspaceAi.error;

  async function turnOn() {
    try {
      if (!hasAgreed) await setConsent.mutateAsync(true);
      await setWorkspaceAi.mutateAsync(true);
    } catch {
      // The mutations keep the error, and it is shown below.
    }
  }

  return (
    <Card size="sm" id="ai">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          AI in this workspace
          <Badge variant={aiEnabled ? "default" : "secondary"}>{aiEnabled ? "On" : "Off"}</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {isOwner && !aiEnabled && <AiNotice />}
        <p className="text-sm text-muted-foreground">
          {aiEnabled
            ? "The tasks in this workspace are sent to Google Gemini, whoever wrote them. Use made-up data only."
            : isOwner
              ? "Turning AI on sends everyone's tasks in this workspace, including those of people who have not agreed themselves."
              : "No tasks from this workspace are sent to Google."}
          {!isOwner && " Only an owner can change this."}
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error instanceof ApiError ? error.message : "Could not change the AI setting"}
          </p>
        )}
        {isOwner && !aiEnabled && (
          <Button disabled={isPending} onClick={() => void turnOn()}>
            {isPending
              ? "Turning on..."
              : hasAgreed
                ? "Turn on AI"
                : "I am 18 or over and I agree, turn on AI"}
          </Button>
        )}
        {isOwner && aiEnabled && (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              disabled={isPending}
              onClick={() => setWorkspaceAi.mutate(false)}
            >
              {isPending ? "Turning off..." : "Turn off AI"}
            </Button>
            <p className="text-xs text-muted-foreground">
              This deletes the AI search data. Your tasks stay.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
