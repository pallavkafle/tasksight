import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchDashboardTasks } from "./tasks-api";

function task(id: string, status: string, dueDate: string | null) {
  return {
    id,
    workspaceId: "w",
    title: id,
    description: "",
    status,
    priority: "medium",
    dueDate,
    labels: [],
    assigneeId: null,
    subtasks: [],
    createdBy: "u",
    version: 0,
    embeddingStatus: "clean",
    completedAt: null,
    createdAt: "2027-01-01T00:00:00.000Z",
    updatedAt: "2027-01-01T00:00:00.000Z",
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchDashboardTasks", () => {
  it("asks the server for the oldest overdue tasks and merges both open statuses", async () => {
    const urls: URL[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = new URL(String(input), "http://localhost");
        urls.push(url);
        const status = url.searchParams.get("status");
        const overdue = url.searchParams.has("dueTo");
        const items = !overdue
          ? [task("working", "in_progress", null)]
          : status === "todo"
            ? [task("b", "todo", "2027-01-02T12:00:00.000Z")]
            : [
                task("a", "in_progress", "2027-01-01T12:00:00.000Z"),
                task("c", "in_progress", "2027-01-03T12:00:00.000Z"),
              ];
        return Promise.resolve(new Response(JSON.stringify({ items, nextCursor: "more" })));
      }),
    );

    const result = await fetchDashboardTasks("w", "2027-01-10", 2);

    expect(result.overdue.map((t) => t.id)).toEqual(["a", "b"]);
    expect(result.inProgress.map((t) => t.id)).toEqual(["working"]);
    const overdueCalls = urls.filter((u) => u.searchParams.has("dueTo"));
    expect(overdueCalls.map((u) => u.searchParams.get("status")).sort()).toEqual([
      "in_progress",
      "todo",
    ]);
    for (const url of overdueCalls) {
      expect(url.searchParams.get("dueTo")).toBe("2027-01-09T23:59:59.999Z");
      expect(url.searchParams.get("sort")).toBe("dueDate:asc");
      expect(url.searchParams.get("limit")).toBe("2");
    }
  });
});
