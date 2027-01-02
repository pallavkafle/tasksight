"use client";

import Link from "next/link";
import { Sparkles } from "lucide-react";
import type { AiAccess } from "@/lib/ai-access";
import { useAiAccess } from "@/lib/use-ai-access";
import { AiConsentCard } from "@/components/ai-consent-card";
import { EmptyState } from "@/components/empty-state";
import { buttonVariants } from "@/components/ui/button";

/** Shown in place of an AI page while a permission is missing. */
export function AiGate() {
  const { access, role } = useAiAccess();
  if (access === "ready") return null;
  if (access === "not-agreed") return <AiConsentCard />;

  return (
    <EmptyState
      icon={<Sparkles className="size-5" />}
      title="AI is off in this workspace"
      description={
        role === "owner"
          ? "You can turn it on after reading what is sent to Google."
          : "An owner of this workspace can turn it on. Everything else works without it."
      }
      action={
        role === "owner" && (
          <Link href="/members#ai" className={buttonVariants()}>
            Read the AI notice
          </Link>
        )
      }
    />
  );
}

/** One line for a place where AI would help, but is not available. */
export function AiHint({ access }: { access: Exclude<AiAccess, "ready"> }) {
  return (
    <p className="text-xs text-muted-foreground">
      {access === "workspace-off" ? (
        "AI suggestions are off in this workspace."
      ) : (
        <>
          To get AI suggestions, read and agree to the AI notice on your{" "}
          <Link href="/account" className="text-primary underline-offset-4 hover:underline">
            Account
          </Link>{" "}
          page.
        </>
      )}
    </p>
  );
}
