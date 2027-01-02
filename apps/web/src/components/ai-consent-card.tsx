"use client";

import { AiNotice } from "@/components/ai-notice";
import { ApiError } from "@/lib/api";
import { useAiAccess, useSetAiConsent } from "@/lib/use-ai-access";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Each person's own agreement. It applies in every workspace. */
export function AiConsentCard() {
  const { hasAgreed } = useAiAccess();
  const setConsent = useSetAiConsent();

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{hasAgreed ? "AI features" : "Use AI features?"}</CardTitle>
        <CardDescription>
          {hasAgreed
            ? "You agreed to this notice. You can use AI wherever an owner has turned it on."
            : "Insight, subtask suggestions, the agent and filling in quick add need your agreement. Everything else works without it."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <AiNotice />
        {setConsent.error && (
          <p role="alert" className="text-sm text-destructive">
            {setConsent.error instanceof ApiError
              ? setConsent.error.message
              : "Could not save your choice"}
          </p>
        )}
        {hasAgreed ? (
          <>
            <p className="text-sm text-muted-foreground">
              If you stop, your tasks are still sent from workspaces where an owner keeps AI on.
            </p>
            <Button
              variant="outline"
              disabled={setConsent.isPending}
              onClick={() => setConsent.mutate(false)}
            >
              {setConsent.isPending ? "Saving..." : "Stop using AI features"}
            </Button>
          </>
        ) : (
          <Button disabled={setConsent.isPending} onClick={() => setConsent.mutate(true)}>
            {setConsent.isPending ? "Saving..." : "I am 18 or over and I agree"}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
