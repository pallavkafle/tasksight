import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { taskHistoryResponseSchema, type TaskHistoryResponse } from "@tasksight/shared";
import { createApp } from "../src/app";
import { AgentProposal } from "../src/models/AgentProposal";
import { RagChunk } from "../src/models/RagChunk";
import { Task } from "../src/models/Task";
import { TaskChange } from "../src/models/TaskChange";
import { User } from "../src/models/User";
import { Workspace } from "../src/models/Workspace";
import { WorkspaceMember } from "../src/models/WorkspaceMember";
import * as tasks from "../src/modules/tasks/service";
import { makePerson, type Person } from "./helpers/people";

const app = createApp();
let owner: Person;
let member: Person;
let workspaceId: string;

async function makeWorkspace(people: Array<[Person, "owner" | "member" | "viewer"]>) {
  const workspace = await Workspace.create({ name: "Team", ownerId: people[0]![0].id });
  await WorkspaceMember.insertMany(
    people.map(([person, role]) => ({ workspaceId: workspace._id, userId: person.id, role })),
  );
  return workspace.id as string;
}

const url = (taskId?: string) => `/workspaces/${workspaceId}/tasks${taskId ? `/${taskId}` : ""}`;
const patch = (person: Person, taskId: string, body: object) =>
  request(app).patch(url(taskId)).set("Authorization", person.auth).send(body);
const history = (person: Person, taskId: string, query = "") =>
  request(app)
    .get(`${url(taskId)}/history${query}`)
    .set("Authorization", person.auth);

async function addTask(body: object = {}): Promise<string> {
  const res = await request(app)
    .post(url())
    .set("Authorization", owner.auth)
    .send({ title: "Write report", ...body })
    .expect(201);
  return res.body.task.id as string;
}

async function readHistory(taskId: string): Promise<TaskHistoryResponse> {
  return taskHistoryResponseSchema.parse((await history(owner, taskId).expect(200)).body);
}

async function makeProposal(taskIds: string[]) {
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
      after: "- [ ] First step",
      subtasks: [{ title: "First step", done: false }],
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
  const approve = (person = owner) =>
    request(app)
      .post("/ai/agent/approve")
      .set("Authorization", person.auth)
      .send({ proposalId: proposal.id, idempotencyKey });
  return { id: proposal.id as string, approve };
}

beforeAll(async () => {
  await Promise.all(
    [Task, TaskChange, RagChunk, User, Workspace, WorkspaceMember, AgentProposal].map((m) =>
      m.init(),
    ),
  );
});

beforeEach(async () => {
  owner = await makePerson("Olivia");
  member = await makePerson("Milan");
  workspaceId = await makeWorkspace([
    [owner, "owner"],
    [member, "member"],
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("every task change is recorded", () => {
  it("records who created and edited a task, with the old and the new values", async () => {
    const taskId = await addTask({ labels: ["a"] });
    await patch(member, taskId, {
      title: "Write the report",
      labels: ["a", "b"],
      dueDate: "2027-02-01T00:00:00.000Z",
      priority: "medium",
    }).expect(200);

    const { items, nextBefore } = await readHistory(taskId);
    expect(nextBefore).toBeNull();
    expect(items).toMatchObject([
      {
        action: "updated",
        source: "person",
        actor: { id: member.id, name: "Milan" },
        version: 1,
        fields: [
          { field: "title", before: "Write report", after: "Write the report" },
          { field: "dueDate", before: null, after: "2027-02-01T00:00:00.000Z" },
          { field: "labels", before: ["a"], after: ["a", "b"] },
        ],
      },
      { action: "created", actor: { id: owner.id, name: "Olivia" }, version: 0, fields: [] },
    ]);
  });

  it("does not record or count a save that changes nothing", async () => {
    const taskId = await addTask({ subtasks: [{ title: "One", done: false }] });
    const res = await patch(owner, taskId, {
      title: "Write report",
      dueDate: null,
      subtasks: [{ title: "One", done: false }],
    }).expect(200);
    expect(res.body.task.version).toBe(0);
    expect((await readHistory(taskId)).items).toHaveLength(1);
  });

  it("keeps only who deleted a task and its title", async () => {
    const taskId = await addTask({ description: "Private details" });
    await patch(owner, taskId, { description: "More details" }).expect(200);
    await request(app).delete(url(taskId)).set("Authorization", member.auth).expect(204);

    const left = await TaskChange.find({ taskId }).lean();
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ action: "deleted", taskTitle: "Write report", fields: [] });
    expect(String(left[0]!.actorId)).toBe(member.id);
    await history(owner, taskId).expect(404);
  });

  it("records the tasks that lose their assignee when someone is removed", async () => {
    const [first, second] = [
      await addTask({ assigneeId: member.id }),
      await addTask({ assigneeId: member.id }),
    ];
    await request(app)
      .delete(`/workspaces/${workspaceId}/members/${member.id}`)
      .set("Authorization", owner.auth)
      .expect(204);

    for (const taskId of [first, second]) {
      expect((await readHistory(taskId)).items[0]).toMatchObject({
        source: "membership",
        actor: { id: owner.id },
        version: 1,
        fields: [{ field: "assigneeId", before: member.id, after: null }],
      });
    }
  });

  it("records an approved AI proposal under the person who approved it", async () => {
    const taskId = await addTask();
    const proposal = await makeProposal([taskId]);
    await proposal.approve(member).expect(200);

    expect((await readHistory(taskId)).items[0]).toMatchObject({
      source: "ai",
      actor: { id: member.id },
      version: 1,
      fields: [{ field: "subtasks", before: [], after: [{ title: "First step", done: false }] }],
    });
    expect(String((await TaskChange.findOne({ taskId, version: 1 }))?.proposalId)).toBe(
      proposal.id,
    );
  });

  it("numbers the changes of a workspace without gaps when many arrive at once", async () => {
    const taskId = await addTask();
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, i) => patch(owner, taskId, { title: `Title ${i}` })),
    );
    expect(results.map((r) => r.status)).toEqual(Array(40).fill(200));

    const changes = await TaskChange.find({ workspaceId }).sort({ seq: 1 }).lean();
    expect(changes.map((c) => c.seq)).toEqual(Array.from({ length: 41 }, (_, i) => i + 1));
    expect(changes.map((c) => c.version)).toEqual(Array.from({ length: 41 }, (_, i) => i));
    // Each change starts from the value that the one before it left behind.
    const titles = changes.slice(1).map((c) => c.fields[0]!);
    titles.slice(1).forEach((field, i) => expect(field.before).toBe(titles[i]!.after));
  });
});

describe("a change and its record are saved together or not at all", () => {
  const failRecord = () =>
    vi.spyOn(TaskChange, "insertMany").mockRejectedValueOnce(new Error("Injected record failure"));

  it("keeps the old task when the record of an edit fails", async () => {
    const taskId = await addTask();
    failRecord();
    await patch(owner, taskId, { title: "Lost" }).expect(500);
    expect(await Task.findById(taskId)).toMatchObject({ title: "Write report", version: 0 });
  });

  it("does not create a task when its record fails", async () => {
    failRecord();
    await request(app)
      .post(url())
      .set("Authorization", owner.auth)
      .send({ title: "Half made" })
      .expect(500);
    expect(await Task.countDocuments({ workspaceId })).toBe(0);
  });

  it("keeps the task and its search data when the record of a deletion fails", async () => {
    const taskId = await addTask();
    await RagChunk.collection.insertOne({
      sourceType: "task",
      sourceId: (await Task.findById(taskId))!._id,
    });
    failRecord();
    await request(app).delete(url(taskId)).set("Authorization", owner.auth).expect(500);
    expect(await Task.countDocuments({ workspaceId })).toBe(1);
    expect(await RagChunk.countDocuments({})).toBe(1);
    expect(await TaskChange.countDocuments({ taskId })).toBe(1);
  });

  it("applies no part of a proposal and lets it be approved again when one step fails", async () => {
    const ids = [await addTask(), await addTask()];
    const proposal = await makeProposal(ids);
    failRecord();
    await proposal.approve().expect(500);
    expect(await Task.countDocuments({ version: 0 })).toBe(2);
    expect((await AgentProposal.findById(proposal.id))?.status).toBe("pending");

    await proposal.approve().expect(200);
    expect(await Task.countDocuments({ version: 1 })).toBe(2);
  });
});

describe("rules are checked where the change is made", () => {
  it("refuses someone who lost the right to edit after the request was let in", async () => {
    const taskId = await addTask();
    await WorkspaceMember.updateOne({ workspaceId, userId: member.id }, { role: "viewer" });
    const refused = { code: "FORBIDDEN" };
    await expect(
      tasks.update(workspaceId, taskId, member.id, { title: "No" }),
    ).rejects.toMatchObject(refused);
    await expect(tasks.remove(workspaceId, taskId, member.id)).rejects.toMatchObject(refused);
    await expect(tasks.create(workspaceId, member.id, { title: "No" })).rejects.toMatchObject(
      refused,
    );
    expect(await TaskChange.countDocuments({ workspaceId })).toBe(1);
  });

  it("applies a proposal once when it is approved several times at once", async () => {
    const taskId = await addTask();
    const proposal = await makeProposal([taskId]);
    const results = await Promise.all(Array.from({ length: 6 }, () => proposal.approve()));
    expect(results.map((r) => r.status)).toEqual(Array(6).fill(200));
    expect(results.filter((r) => r.body.alreadyApproved === false)).toHaveLength(1);
    expect((await Task.findById(taskId))?.subtasks).toHaveLength(1);
    expect((await readHistory(taskId)).items).toHaveLength(2);
  });

  it("never lets a proposal overwrite an edit made at the same moment", async () => {
    for (let round = 0; round < 15; round++) {
      const taskId = await addTask();
      const proposal = await makeProposal([taskId]);
      const [edit, approval] = await Promise.all([
        patch(member, taskId, { subtasks: [{ title: "Mine", done: false }] }),
        proposal.approve(),
      ]);
      expect(edit.status).toBe(200);
      expect([200, 409]).toContain(approval.status);
      const task = await Task.findById(taskId);
      expect(task?.version).toBe(approval.status === 200 ? 2 : 1);
      expect(task?.subtasks.map((s) => s.title)).toEqual(["Mine"]);
    }
  });

  it("does not let the last assignee check race with a removal", async () => {
    for (let round = 0; round < 10; round++) {
      const person = await makePerson();
      await WorkspaceMember.create({ workspaceId, userId: person.id, role: "member" });
      const taskId = await addTask();
      await Promise.all([
        patch(owner, taskId, { assigneeId: person.id }),
        request(app)
          .delete(`/workspaces/${workspaceId}/members/${person.id}`)
          .set("Authorization", owner.auth),
      ]);
      expect((await Task.findById(taskId))?.assigneeId).toBeNull();
    }
  });

  it("saves an edit while the search worker writes to the same task", async () => {
    const taskId = await addTask();
    for (let round = 1; round <= 20; round++) {
      const [edit] = await Promise.all([
        patch(owner, taskId, { title: `Round ${round}` }),
        ...Array.from({ length: 5 }, () =>
          Task.updateOne({ _id: taskId }, { embeddingLeaseUntil: new Date() }),
        ),
      ]);
      expect(edit.status).toBe(200);
      expect(edit.body.task.version).toBe(round);
    }
  });

  it("marks a task for new search data when its labels change", async () => {
    const taskId = await addTask();
    await Task.updateOne({ _id: taskId }, { embeddingStatus: "clean" });
    await patch(owner, taskId, { priority: "high" }).expect(200);
    expect((await Task.findById(taskId))?.embeddingStatus).toBe("clean");
    await patch(owner, taskId, { labels: ["urgent"] }).expect(200);
    expect((await Task.findById(taskId))?.embeddingStatus).toBe("dirty");
  });
});

describe("GET /workspaces/:workspaceId/tasks/:taskId/history", () => {
  it("returns pages, newest first", async () => {
    const taskId = await addTask();
    for (const title of ["B", "C", "D"]) await patch(owner, taskId, { title }).expect(200);
    const first = (await history(owner, taskId, "?limit=3").expect(200)).body;
    expect(first.items.map((c: { version: number }) => c.version)).toEqual([3, 2, 1]);
    const second = (await history(owner, taskId, `?limit=3&before=${first.nextBefore}`)).body;
    expect(second.items.map((c: { version: number }) => c.version)).toEqual([0]);
    expect(second.nextBefore).toBeNull();
    await history(owner, taskId, "?limit=500").expect(400);
  });

  it("is open to viewers and closed to everyone outside the workspace", async () => {
    const taskId = await addTask();
    const [viewer, outsider] = [await makePerson(), await makePerson()];
    await WorkspaceMember.create({ workspaceId, userId: viewer.id, role: "viewer" });
    await history(viewer, taskId).expect(200);
    await history(outsider, taskId).expect(403);
    await request(app)
      .get(`${url(taskId)}/history`)
      .expect(401);

    const other = await makeWorkspace([[outsider, "owner"]]);
    await request(app)
      .get(`/workspaces/${other}/tasks/${taskId}/history`)
      .set("Authorization", outsider.auth)
      .expect(404);
  });
});
