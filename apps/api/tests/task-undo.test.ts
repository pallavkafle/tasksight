import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deletedTaskListSchema,
  taskHistoryResponseSchema,
  undoChangeResponseSchema,
} from "@tasksight/shared";
import { createApp } from "../src/app";
import { AgentProposal } from "../src/models/AgentProposal";
import { DeletedTask } from "../src/models/DeletedTask";
import { Task } from "../src/models/Task";
import { TaskChange } from "../src/models/TaskChange";
import { User } from "../src/models/User";
import { Workspace } from "../src/models/Workspace";
import { WorkspaceMember } from "../src/models/WorkspaceMember";
import { makePerson, type Person } from "./helpers/people";

const app = createApp();
const DAY = 24 * 60 * 60 * 1000;
let owner: Person;
let member: Person;
let workspaceId: string;

const call = (person: Person, method: "get" | "post" | "patch" | "delete", path: string) =>
  request(app)[method](`/workspaces/${workspaceId}${path}`).set("Authorization", person.auth);
const edit = (taskId: string, body: object, person = owner) =>
  call(person, "patch", `/tasks/${taskId}`).send(body);
const undo = (changeId: string, person = owner) =>
  call(person, "post", `/changes/${changeId}/undo`);
const remove = (taskId: string, person = owner) => call(person, "delete", `/tasks/${taskId}`);
const restore = (taskId: string, person = owner) =>
  call(person, "post", `/deleted-tasks/${taskId}/restore`);

async function addTask(body: object = {}): Promise<string> {
  const res = await call(owner, "post", "/tasks").send({ title: "Report", ...body });
  expect(res.status).toBe(201);
  return res.body.task.id as string;
}

async function history(taskId: string) {
  const res = await call(owner, "get", `/tasks/${taskId}/history`).expect(200);
  return taskHistoryResponseSchema.parse(res.body).items;
}
const lastChange = async (taskId: string) => (await history(taskId))[0]!.id;

async function approveAiSubtasks(taskIds: string[]) {
  const idempotencyKey = randomUUID();
  const targets = await Promise.all(taskIds.map((id) => Task.findById(id).orFail()));
  const proposal = await AgentProposal.create({
    workspaceId,
    createdBy: owner.id,
    actions: targets.map((task) => ({
      id: randomUUID(),
      taskId: task._id,
      tool: "generate_subtasks",
      description: "Add a step",
      taskTitle: task.title,
      before: "(none)",
      after: "- [ ] Step",
      subtasks: [{ title: "Step", done: false }],
    })),
    targetVersions: targets.map((task) => ({ taskId: task._id, version: task.version })),
    snapshot: targets.map((task) => ({
      taskId: task._id,
      version: task.version,
      title: task.title,
      subtasks: [],
    })),
    expiresAt: new Date(Date.now() + 60_000),
    idempotencyKey,
  });
  await request(app)
    .post("/ai/agent/approve")
    .set("Authorization", owner.auth)
    .send({ proposalId: proposal.id, idempotencyKey })
    .expect(200);
}

beforeAll(async () => {
  await Promise.all(
    [Task, TaskChange, DeletedTask, User, Workspace, WorkspaceMember, AgentProposal].map((m) =>
      m.init(),
    ),
  );
});

beforeEach(async () => {
  [owner, member] = [await makePerson("Olivia"), await makePerson("Milan")];
  workspaceId = (await Workspace.create({ name: "Team", ownerId: owner.id })).id as string;
  await WorkspaceMember.insertMany([
    { workspaceId, userId: owner.id, role: "owner" },
    { workspaceId, userId: member.id, role: "member" },
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("undo a change", () => {
  it("puts the old values back and records who did it", async () => {
    const taskId = await addTask({ dueDate: "2027-02-01T12:00:00.000Z", labels: ["a"] });
    await edit(taskId, { title: "New", status: "done", dueDate: null, labels: [] }).expect(200);
    const changeId = await lastChange(taskId);

    const res = await undo(changeId, member).expect(200);
    const { tasks } = undoChangeResponseSchema.parse(res.body);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      id: taskId,
      title: "Report",
      status: "todo",
      completedAt: null,
      dueDate: "2027-02-01T12:00:00.000Z",
      labels: ["a"],
      version: 2,
    });
    expect((await history(taskId))[0]).toMatchObject({
      action: "updated",
      source: "person",
      actor: { id: member.id },
      undoOf: changeId,
    });
  });

  it("keeps later edits to other fields", async () => {
    const taskId = await addTask();
    await edit(taskId, { title: "New" }).expect(200);
    const changeId = await lastChange(taskId);
    await edit(taskId, { priority: "high" }).expect(200);
    await undo(changeId).expect(200);
    expect(await Task.findById(taskId)).toMatchObject({ title: "Report", priority: "high" });
  });

  it("is refused when one of its fields was changed again later", async () => {
    const taskId = await addTask();
    await edit(taskId, { title: "New", priority: "high" }).expect(200);
    const changeId = await lastChange(taskId);
    await edit(taskId, { title: "Newer" }, member).expect(200);

    const res = await undo(changeId).expect(409);
    expect(res.body.error.message).toContain("changed again later");
    expect(res.body.error.details.map((d: { path: string }) => d.path)).toEqual(["title"]);
    expect(await Task.findById(taskId)).toMatchObject({
      title: "Newer",
      priority: "high",
      version: 2,
    });
  });

  it("can itself be undone, and repeating it changes nothing", async () => {
    const taskId = await addTask();
    await edit(taskId, { title: "New" }).expect(200);
    const changeId = await lastChange(taskId);
    const results = await Promise.all([undo(changeId), undo(changeId), undo(changeId)]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await Task.findById(taskId)).toMatchObject({ title: "Report", version: 2 });

    await undo(await lastChange(taskId)).expect(200);
    expect(await Task.findById(taskId)).toMatchObject({ title: "New", version: 3 });
  });

  it("never overwrites an edit made at the same moment", async () => {
    for (let round = 0; round < 20; round++) {
      const taskId = await addTask();
      await edit(taskId, { title: "New" }).expect(200);
      const changeId = await lastChange(taskId);
      const [edited, undone] = await Promise.all([
        edit(taskId, { title: "Mine", baseVersion: 1 }, member),
        undo(changeId),
      ]);
      expect([edited.status, undone.status].sort()).toEqual([200, 409]);
      const title = edited.status === 200 ? "Mine" : "Report";
      expect(await Task.findById(taskId)).toMatchObject({ title, version: 2 });
    }
  });

  it("does not assign a task to someone who has left", async () => {
    const taskId = await addTask({ assigneeId: member.id });
    await edit(taskId, { assigneeId: null }).expect(200);
    const changeId = await lastChange(taskId);
    await call(owner, "delete", `/members/${member.id}`).expect(204);
    await undo(changeId).expect(400);
    expect((await Task.findById(taskId))?.assigneeId).toBeNull();
  });

  it("only takes back edits", async () => {
    const taskId = await addTask();
    await undo(await lastChange(taskId)).expect(400);
    await undo("not-an-id").expect(404);
    await undo(taskId).expect(404);
  });
});

describe("undo an approved AI proposal", () => {
  it("takes back the whole approval", async () => {
    const ids = [await addTask(), await addTask()];
    await approveAiSubtasks(ids);
    const res = await undo(await lastChange(ids[0]!)).expect(200);
    expect(res.body.tasks).toHaveLength(2);
    for (const id of ids) {
      expect(await Task.findById(id)).toMatchObject({ subtasks: [], version: 2 });
    }
  });

  it("takes back nothing when one of the tasks was changed later", async () => {
    const ids = [await addTask(), await addTask()];
    await approveAiSubtasks(ids);
    await edit(ids[1]!, { subtasks: [{ title: "Step", done: true }] }).expect(200);
    await undo(await lastChange(ids[0]!)).expect(409);
    expect((await Task.findById(ids[0]))?.subtasks).toHaveLength(1);
  });

  it("says so when one of the tasks was deleted, and works again after a restore", async () => {
    const ids = [await addTask(), await addTask()];
    await approveAiSubtasks(ids);
    const changeId = await lastChange(ids[0]!);
    await remove(ids[1]!).expect(204);
    const res = await undo(changeId).expect(409);
    expect(res.body.error.message).toContain("was deleted");
    expect((await Task.findById(ids[0]))?.subtasks).toHaveLength(1);

    await restore(ids[1]!).expect(200);
    await undo(changeId).expect(200);
    expect(await Task.countDocuments({ subtasks: [] })).toBe(2);
  });

  it("is all or nothing when the save fails", async () => {
    const ids = [await addTask(), await addTask()];
    await approveAiSubtasks(ids);
    const changeId = await lastChange(ids[0]!);
    vi.spyOn(TaskChange, "insertMany").mockRejectedValueOnce(new Error("Injected"));
    await undo(changeId).expect(500);
    expect(await Task.countDocuments({ version: 1 })).toBe(2);
  });
});

describe("restore a deleted task", () => {
  it("hides the task everywhere and brings it back with its history", async () => {
    const taskId = await addTask({
      description: "Details",
      status: "done",
      labels: ["a"],
      assigneeId: member.id,
      subtasks: [{ title: "One", done: true }],
    });
    await edit(taskId, { title: "New" }).expect(200);
    const before = (await call(owner, "get", `/tasks/${taskId}`)).body.task;
    await remove(taskId, member).expect(204);

    await call(owner, "get", `/tasks/${taskId}`).expect(404);
    await call(owner, "get", `/tasks/${taskId}/history`).expect(404);
    await edit(taskId, { title: "No" }).expect(404);
    expect((await call(owner, "get", "/tasks")).body.items).toEqual([]);
    expect((await call(owner, "get", "/tasks/stats")).body.total).toBe(0);
    const list = deletedTaskListSchema.parse((await call(owner, "get", "/deleted-tasks")).body);
    expect(list.items).toMatchObject([{ id: taskId, title: "New", deletedBy: "Milan" }]);

    const restored = (await restore(taskId).expect(200)).body.task;
    expect(restored).toMatchObject({
      ...before,
      updatedAt: expect.any(String),
      version: 3,
      embeddingStatus: "dirty",
    });
    expect((await history(taskId)).map((c) => c.action)).toEqual([
      "restored",
      "deleted",
      "updated",
      "created",
    ]);
    expect((await call(owner, "get", "/deleted-tasks")).body.items).toEqual([]);
  });

  it("still allows undo and conflict checks after a restore", async () => {
    const taskId = await addTask();
    await edit(taskId, { title: "New" }).expect(200);
    const changeId = await lastChange(taskId);
    await remove(taskId).expect(204);
    await restore(taskId).expect(200);
    await edit(taskId, { title: "Old tab", baseVersion: 0 }).expect(409);
    await undo(changeId).expect(200);
    expect((await Task.findById(taskId))?.title).toBe("Report");
  });

  it("marks the contents to expire 30 days after the deletion, until it is restored", async () => {
    const taskId = await addTask();
    await edit(taskId, { description: "Private" }).expect(200);
    await remove(taskId).expect(204);

    const ttl = (await DeletedTask.collection.indexes()).find((i) => i.key.deletedAt === 1);
    expect(ttl?.expireAfterSeconds).toBe((30 * DAY) / 1000);
    const changeTtl = (await TaskChange.collection.indexes()).find((i) => "purgeAt" in i.key);
    expect(changeTtl?.expireAfterSeconds).toBe(0);
    const withContents = await TaskChange.find({
      taskId,
      action: mongoose.trusted({ $ne: "deleted" }),
    });
    expect(withContents).toHaveLength(2);
    for (const change of withContents) {
      const days = (change.purgeAt!.getTime() - Date.now()) / DAY;
      expect(Math.round(days)).toBe(30);
    }

    await restore(taskId).expect(200);
    expect(await TaskChange.countDocuments({ taskId, purgeAt: null })).toBe(4);
  });

  it("unassigns someone who left while the task was deleted", async () => {
    const taskId = await addTask({ assigneeId: member.id });
    await remove(taskId).expect(204);
    await call(owner, "delete", `/members/${member.id}`).expect(204);
    expect((await restore(taskId).expect(200)).body.task.assigneeId).toBeNull();
    expect((await history(taskId))[0]).toMatchObject({
      action: "restored",
      fields: [{ field: "assigneeId", before: member.id, after: null }],
    });
  });

  it("restores once when it is asked twice at the same moment", async () => {
    const taskId = await addTask();
    await remove(taskId).expect(204);
    const results = await Promise.all([restore(taskId), restore(taskId, member)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 404]);
    expect(await Task.countDocuments({ workspaceId })).toBe(1);
  });

  it("loses nothing when deleting or restoring fails halfway", async () => {
    const taskId = await addTask();
    const fail = () =>
      vi.spyOn(TaskChange, "insertMany").mockRejectedValueOnce(new Error("Injected"));
    fail();
    await remove(taskId).expect(500);
    expect(await Task.countDocuments({})).toBe(1);
    expect(await DeletedTask.countDocuments({})).toBe(0);
    await remove(taskId).expect(204);
    fail();
    await restore(taskId).expect(500);
    expect(await Task.countDocuments({})).toBe(0);
    expect(await DeletedTask.countDocuments({})).toBe(1);
  });
});

describe("who can undo and restore", () => {
  it("is closed to viewers, other workspaces and people who are not signed in", async () => {
    const [viewer, outsider] = [await makePerson(), await makePerson()];
    await WorkspaceMember.create({ workspaceId, userId: viewer.id, role: "viewer" });
    const taskId = await addTask();
    await edit(taskId, { title: "New" }).expect(200);
    const changeId = await lastChange(taskId);
    const gone = await addTask();
    await remove(gone).expect(204);

    for (const person of [viewer, outsider]) {
      await undo(changeId, person).expect(403);
      await restore(gone, person).expect(403);
      await call(person, "get", "/deleted-tasks").expect(403);
    }
    await request(app).post(`/workspaces/${workspaceId}/changes/${changeId}/undo`).expect(401);

    const mine = workspaceId;
    workspaceId = (await Workspace.create({ name: "Other", ownerId: outsider.id })).id as string;
    await WorkspaceMember.create({ workspaceId, userId: outsider.id, role: "owner" });
    await undo(changeId, outsider).expect(404);
    await restore(gone, outsider).expect(404);
    expect((await call(outsider, "get", "/deleted-tasks").expect(200)).body.items).toEqual([]);
    workspaceId = mine;
    expect((await Task.findById(taskId))?.title).toBe("New");
  });
});
