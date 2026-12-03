import type { Subtask } from "@tasksight/shared";

export function mergeSubtasks(existing: Subtask[], titles: string[], max: number): Subtask[] {
  const limit = Math.max(0, Math.floor(max));
  const merged = existing.slice(0, limit);
  const knownTitles = new Set(merged.map(({ title }) => title.trim().toLowerCase()));

  for (const rawTitle of titles) {
    if (merged.length >= limit) break;
    const title = rawTitle.trim();
    const normalized = title.toLowerCase();
    if (!title || knownTitles.has(normalized)) continue;
    knownTitles.add(normalized);
    merged.push({ title, done: false });
  }

  return merged;
}
