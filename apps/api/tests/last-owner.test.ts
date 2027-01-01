import { Types } from "mongoose";
import request from "supertest";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { Task } from "../src/models/Task";
import { User } from "../src/models/User";
import { Workspace } from "../src/models/Workspace";
import { WorkspaceMember } from "../src/models/WorkspaceMember";
import { signAccessToken } from "../src/modules/auth/tokens";
import * as workspaces from "../src/modules/workspaces/service";

const app = createApp();
const ROUNDS = 20;

interface Person {
  id: string;
  auth: string;
}

async function makePerson(): Promise<Person> {
  const id = new Types.ObjectId();
  await User.create({ _id: id, name: "Owner", email: `${id}@test.local`, passwordHash: "unused" });
  return { id: String(id), auth: `Bearer ${await signAccessToken(String(id))}` };
}

async function makeWorkspace(owners: Person[]): Promise<string> {
  const workspace = await Workspace.create({ name: "Team", ownerId: owners[0]!.id });
  await WorkspaceMember.insertMany(
    owners.map((owner) => ({ workspaceId: workspace._id, userId: owner.id, role: "owner" })),
  );
  return workspace.id;
}

const leave = (workspaceId: string, person: Person) =>
  request(app).delete(`/workspaces/${workspaceId}/leave`).set("Authorization", person.auth);
const remove = (workspaceId: string, actor: Person, target: Person) =>
  request(app)
    .delete(`/workspaces/${workspaceId}/members/${target.id}`)
    .set("Authorization", actor.auth);
const stepDown = (workspaceId: string, person: Person) =>
  request(app)
    .patch(`/workspaces/${workspaceId}/members/${person.id}`)
    .set("Authorization", person.auth)
    .send({ role: "member" });

const countOwners = (workspaceId: string) =>
  WorkspaceMember.countDocuments({ workspaceId, role: "owner" });

beforeAll(async () => {
  await Promise.all([Task.init(), User.init(), Workspace.init(), WorkspaceMember.init()]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a workspace always keeps one owner", () => {
  const races: Array<[string, (ws: string, a: Person, b: Person) => request.Test[]]> = [
    ["both owners leave", (ws, a, b) => [leave(ws, a), leave(ws, b)]],
    ["both owners remove each other", (ws, a, b) => [remove(ws, a, b), remove(ws, b, a)]],
    ["one steps down while the other leaves", (ws, a, b) => [stepDown(ws, a), leave(ws, b)]],
  ];

  it.each(races)("when %s at the same time", async (_name, start) => {
    const a = await makePerson();
    const b = await makePerson();
    for (let round = 0; round < ROUNDS; round++) {
      const workspaceId = await makeWorkspace([a, b]);
      const results = await Promise.all(start(workspaceId, a, b));
      expect(results.map((r) => r.status).sort()).toEqual([204, 403]);
      expect(await countOwners(workspaceId)).toBe(1);
    }
  });
});

describe("membership changes are all or nothing", () => {
  it("keeps the member when unassigning their tasks fails", async () => {
    const [owner, other] = [await makePerson(), await makePerson()];
    const workspaceId = await makeWorkspace([owner, other]);
    vi.spyOn(Task, "updateMany").mockImplementationOnce(() => {
      throw new Error("Injected task failure");
    });

    expect((await remove(workspaceId, owner, other)).status).toBe(500);
    expect(await countOwners(workspaceId)).toBe(2);
  });

  it("does not create a workspace without an owner", async () => {
    const person = await makePerson();
    vi.spyOn(WorkspaceMember, "create").mockImplementationOnce(() => {
      throw new Error("Injected membership failure");
    });

    const res = await request(app)
      .post("/workspaces")
      .set("Authorization", person.auth)
      .send({ name: "Half made" });
    expect(res.status).toBe(500);
    expect(await Workspace.countDocuments({ name: "Half made" })).toBe(0);
  });

  it("refuses an owner who was demoted after the role check", async () => {
    const [owner, demoted, target] = [await makePerson(), await makePerson(), await makePerson()];
    const workspaceId = await makeWorkspace([owner, demoted, target]);
    await workspaces.changeRole(workspaceId, owner.id, demoted.id, "member");

    const refused = { code: "FORBIDDEN", message: "Insufficient role" };
    await expect(workspaces.removeMember(workspaceId, demoted.id, target.id)).rejects.toMatchObject(
      refused,
    );
    await expect(
      workspaces.changeRole(workspaceId, demoted.id, demoted.id, "owner"),
    ).rejects.toMatchObject(refused);
    await expect(
      workspaces.addMember(workspaceId, demoted.id, { email: "x@test.local", role: "owner" }),
    ).rejects.toMatchObject(refused);
    expect(await countOwners(workspaceId)).toBe(2);
  });

  it("unassigns the tasks of someone who leaves", async () => {
    const [owner, other] = [await makePerson(), await makePerson()];
    const workspaceId = await makeWorkspace([owner, other]);
    const task = await Task.create({
      workspaceId,
      title: "Assigned",
      createdBy: owner.id,
      assigneeId: other.id,
    });

    expect((await leave(workspaceId, other)).status).toBe(204);
    expect((await Task.findById(task.id))?.assigneeId).toBeNull();
  });
});
