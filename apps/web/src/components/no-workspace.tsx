import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { buttonVariants } from "@/components/ui/button";

export function NoWorkspace() {
  return (
    <EmptyState
      className="mx-auto mt-10 max-w-xl"
      title="You are not in a workspace yet"
      description="Create one to start adding tasks."
      action={
        <Link href="/members" className={buttonVariants()}>
          Create a workspace
        </Link>
      }
    />
  );
}
