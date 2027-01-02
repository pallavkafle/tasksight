import { Button } from "@/components/ui/button";

/** Shown under a field that was changed elsewhere while the person was editing it. */
export function ConflictNote({ theirs, onUse }: { theirs: string; onUse: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-md border border-coral bg-muted px-3 py-2 text-sm">
      <p className="min-w-0 break-words whitespace-pre-wrap">
        <span className="font-medium">Saved in the meantime:</span> {theirs}
      </p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-label={`Use this: ${theirs}`}
        onClick={onUse}
      >
        Use this
      </Button>
    </div>
  );
}
