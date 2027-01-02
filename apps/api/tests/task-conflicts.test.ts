import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { Task } from "../src/models/Task";
import { TaskChange } from "../src/models/TaskChange";
import { User } from "../src/models/User";
import { Workspace } from "../src/models/Workspace";
import { WorkspaceMember } from "../src/models/WorkspaceMember";
import { makePerson, type Person } from "./helpers/people";

const app = createApp();
const ROUNDS = 25;
let ann: Person;
let ben: Person;
let workspaceId: string;

const patch = (person: Person, taskId: string, body: object) =>
  request(app)
    .patch(`/workspaces/${workspaceId}/tasks/${taskId}`)
    .set("Authorization", person.auth)
    .send(body);

async function addTask(body: object = {}): Promise<string> {
  const res = await request(app)
    .post(`/workspaces/${workspaceId}/tasks`)
    .set("Authorization", ann.auth)
    .send({ title: "Start", ...body })
    .expect(201);
  return res.body.task.id as string;
}

beforeAll(async () => {
  await Promise.all([Task, TaskChange, User, Workspace, WorkspaceMember].map((m) => m.init()));
});

beforeEach(async () => {
  [ann, ben] = [await makePerson("Ann"), await makePerson("Ben")];
  const workspace = await Workspace.create({ name: "Team", ownerId: ann.id });
  workspaceId = workspace.id as string;
  await WorkspaceMember.insertMany(
    [ann, ben].map((person) => ({ workspaceId, userId: person.id, role: "owner" })),
  );
});

describe("two people edit the version they both started from", () => {
  it("keeps both edits when they change different fields", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const taskId = await addTask();
      const results = await Promise.all([
        patch(ann, taskId, { title: "Ann's title", baseVersion: 0 }),
        patch(ben, taskId, { priority: "high", baseVersion: 0 }),
      ]);
      expect(results.map((r) => r.status)).toEqual([200, 200]);
      expect(await Task.findById(taskId)).toMatchObject({
        title: "Ann's title",
        priority: "high",
        version: 2,
      });
    }
  });

  it("saves one edit and refuses the other when they change the same field", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const taskId = await addTask();
      const results = await Promise.all([
        patch(ann, taskId, { title: "Ann's title", baseVersion: 0 }),
        patch(ben, taskId, { title: "Ben's title", baseVersion: 0 }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      const winner = results.find((r) => r.status === 200)!;
      const task = await Task.findById(taskId);
      expect(task).toMatchObject({ title: winner.body.task.title, version: 1 });
    }
  });
});

describe("PATCH with baseVersion", () => {
  it("names the fields in conflict and saves none of the edit", async () => {
    const taskId = await addTask();
    await patch(ann, taskId, { title: "New", status: "done", baseVersion: 0 }).expect(200);
    const res = await patch(ben, taskId, {
      title: "Other",
      status: "in_progress",
      priority: "high",
      baseVersion: 0,
    }).expect(409);

    expect(res.body.error.code).toBe("CONFLICT");
    expect(res.body.error.details.map((d: { path: string }) => d.path)).toEqual([
      "title",
      "status",
    ]);
    expect(await Task.findById(taskId)).toMatchObject({
      title: "New",
      priority: "medium",
      version: 1,
    });
    expect(await TaskChange.countDocuments({ taskId })).toBe(2);
  });

  it("accepts the same value that someone else already saved", async () => {
    const taskId = await addTask();
    await patch(ann, taskId, { status: "done", baseVersion: 0 }).expect(200);
    const res = await patch(ben, taskId, { status: "done", baseVersion: 0 }).expect(200);
    expect(res.body.task.version).toBe(1);
  });

  it("looks at every change since the base version, not only the last one", async () => {
    const taskId = await addTask();
    await patch(ann, taskId, { title: "New", baseVersion: 0 }).expect(200);
    await patch(ann, taskId, { priority: "low", baseVersion: 1 }).expect(200);
    await patch(ben, taskId, { title: "Other", baseVersion: 0 }).expect(409);
    await patch(ben, taskId, { title: "Other", baseVersion: 1 }).expect(200);
  });

  it("refuses when the record of what changed in between is gone", async () => {
    const taskId = await addTask();
    await patch(ann, taskId, { priority: "low" }).expect(200);
    await TaskChange.deleteMany({ taskId });
    await patch(ben, taskId, { title: "Other", baseVersion: 0 }).expect(409);
  });

  it("refuses a version that does not exist yet", async () => {
    const taskId = await addTask();
    await patch(ann, taskId, { title: "New", baseVersion: 7 }).expect(400);
    await patch(ann, taskId, { title: "New", baseVersion: -1 }).expect(400);
  });

  it("still saves a request without a base version", async () => {
    const taskId = await addTask();
    await patch(ann, taskId, { title: "New" }).expect(200);
    await patch(ben, taskId, { title: "Other" }).expect(200);
  });
});
