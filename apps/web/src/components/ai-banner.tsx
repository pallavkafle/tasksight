"use client";

import { useState } from "react";
import Link from "next/link";
import { useAiAccess } from "@/lib/use-ai-access";
import { Button, buttonVariants } from "@/components/ui/button";

function wasHidden(storageKey: string): boolean {
  try {
    return window.localStorage.getItem(storageKey) !== null;
  } catch {
    return false;
  }
}

/** Tells owners why AI features are missing, and members that their tasks are sent to Google. */
export function AiBanner({ workspaceId }: { workspaceId: string }) {
  const { access, role } = useAiAccess();
  const storageKey = `tasksight.aiBannerHidden.${access}.${workspaceId}`;

  if (access === "not-agreed") {
    return (
      <Banner key={storageKey} storageKey={storageKey} href="/account">
        AI is on in this workspace, so its tasks are sent to Google, whoever wrote them. You have
        not agreed to use AI features yourself.
      </Banner>
    );
  }
  if (access === "workspace-off" && role === "owner") {
    return (
      <Banner key={storageKey} storageKey={storageKey} href="/members#ai">
        AI is off in this workspace, so nothing is sent to Google. Quick add opens the task form,
        and Insight is not available.
      </Banner>
    );
  }
  return null;
}

function Banner({
  storageKey,
  href,
  children,
}: {
  storageKey: string;
  href: string;
  children: React.ReactNode;
}) {
  const [hidden, setHidden] = useState(() => wasHidden(storageKey));
  if (hidden) return null;

  function hide() {
    setHidden(true);
    try {
      window.localStorage.setItem(storageKey, "1");
    } catch {
      // Storage can be blocked. The banner then comes back next time.
    }
  }

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-2.5 text-sm"
    >
      <p className="min-w-0 flex-1 basis-64">{children}</p>
      <div className="flex gap-2">
        <Link href={href} className={buttonVariants({ size: "sm", variant: "outline" })}>
          Read the AI notice
        </Link>
        <Button size="sm" variant="ghost" onClick={hide}>
          Hide
        </Button>
      </div>
    </div>
  );
}
