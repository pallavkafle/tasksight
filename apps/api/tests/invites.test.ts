import { Types } from "mongoose";
import { symbols } from "pino";
import request from "supertest";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  acceptInviteResponseSchema,
  createInviteResponseSchema,
  inviteListSchema,
  invitePreviewSchema,
  type WorkspaceRole,
} from "@tasksight/shared";
import { createApp } from "../src/app";
import { env } from "../src/config/env";
import { logger } from "../src/logger";
import { User } from "../src/models/User";
import { Workspace } from "../src/models/Workspace";
import { WorkspaceInvite } from "../src/models/WorkspaceInvite";
import { WorkspaceMember } from "../src/models/WorkspaceMember";
import { signAccessToken } from "../src/modules/auth/tokens";

const INVALID_MESSAGE = "This invite link is not valid any more. Ask for a new one.";

interface Person {
  id: string;
  auth: string;
}

let app = createApp();
let owner: Person;
let workspaceId: string;

async function makePerson(name = "Person"): Promise<Person> {
  const id = new Types.ObjectId();
  await User.create({ _id: id, name, email: `${id}@test.local`, passwordHash: "unused" });
  return { id: String(id), auth: `Bearer ${await signAccessToken(String(id))}` };
}

async function joinAs(role: WorkspaceRole): Promise<Person> {
  const person = await makePerson();
  await WorkspaceMember.create({ workspaceId, userId: person.id, role });
  return person;
}

const postInvite = (by: Person, body: object = { role: "member" }) =>
  request(app).post(`/workspaces/${workspaceId}/invites`).set("Authorization", by.auth).send(body);
const listInvites = (by: Person) =>
  request(app).get(`/workspaces/${workspaceId}/invites`).set("Authorization", by.auth);
const revoke = (by: Person, inviteId: string) =>
  request(app)
    .delete(`/workspaces/${workspaceId}/invites/${inviteId}`)
    .set("Authorization", by.auth);
const preview = (token: string) => request(app).post("/invites/preview").send({ token });
const accept = (by: Person, token: string) =>
  request(app).post("/invites/accept").set("Authorization", by.auth).send({ token });

async function makeInvite(body: object = { role: "member" }) {
  const res = await postInvite(owner, body);
  expect(res.status).toBe(201);
  return createInviteResponseSchema.parse(res.body);
}

const memberCount = (userId?: string) =>
  WorkspaceMember.countDocuments({ workspaceId, ...(userId ? { userId } : {}) });

beforeAll(async () => {
  await Promise.all([
    User.init(),
    Workspace.init(),
    WorkspaceMember.init(),
    WorkspaceInvite.init(),
  ]);
});

beforeEach(async () => {
  app = createApp();
  owner = await makePerson("Asha");
  const workspace = await Workspace.create({ name: "Team", ownerId: owner.id });
  workspaceId = workspace.id;
  await WorkspaceMember.create({ workspaceId, userId: owner.id, role: "owner" });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("creating and managing invites", () => {
  it("returns the token once and stores only a hash", async () => {
    const { invite, token } = await makeInvite({ role: "viewer", label: " for Ben " });
    expect(invite).toMatchObject({ role: "viewer", label: "for Ben" });
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    const days = (Date.parse(invite.expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeCloseTo(7, 2);

    const stored = await WorkspaceInvite.findById(invite.id).lean();
    expect(JSON.stringify(stored)).not.toContain(token);

    const list = await listInvites(owner);
    expect(list.status).toBe(200);
    expect(inviteListSchema.parse(list.body).invites).toEqual([invite]);
    expect(JSON.stringify(list.body)).not.toMatch(/token/i);
  });

  it("never grants the owner role and rejects a long label", async () => {
    expect((await postInvite(owner, { role: "owner" })).status).toBe(400);
    expect((await postInvite(owner, { role: "member", label: "x".repeat(61) })).status).toBe(400);
  });

  it("lets only owners create, list and revoke", async () => {
    const { invite } = await makeInvite();
    const others = [await joinAs("member"), await joinAs("viewer"), await makePerson("Outsider")];
    for (const person of others) {
      expect((await postInvite(person)).status).toBe(403);
      expect((await listInvites(person)).status).toBe(403);
      expect((await revoke(person, invite.id)).status).toBe(403);
    }
    expect((await request(app).post(`/workspaces/${workspaceId}/invites`)).status).toBe(401);
    expect((await request(app).get(`/workspaces/${workspaceId}/invites`)).status).toBe(401);
    expect(
      (await request(app).delete(`/workspaces/${workspaceId}/invites/${invite.id}`)).status,
    ).toBe(401);
  });

  it("cannot revoke an invite of another workspace", async () => {
    const { invite, token } = await makeInvite();
    const stranger = await makePerson();
    const other = await Workspace.create({ name: "Other", ownerId: stranger.id });
    await WorkspaceMember.create({ workspaceId: other._id, userId: stranger.id, role: "owner" });

    const res = await request(app)
      .delete(`/workspaces/${other.id}/invites/${invite.id}`)
      .set("Authorization", stranger.auth);
    expect(res.status).toBe(404);
    expect((await preview(token)).status).toBe(200);
    expect((await revoke(owner, "abc")).status).toBe(404);
  });

  it("keeps at most 20 pending invites, even when created at once", async () => {
    const results = await Promise.all(Array.from({ length: 24 }, () => postInvite(owner)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(20);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);

    const [first] = inviteListSchema.parse((await listInvites(owner)).body).invites;
    expect((await revoke(owner, first!.id)).status).toBe(204);
    expect((await postInvite(owner)).status).toBe(201);
  });
});

describe("previewing and accepting invites", () => {
  it("shows the workspace to a signed-out visitor, then lets a person join", async () => {
    const { token } = await makeInvite({ role: "viewer", label: "private note" });
    const shown = await preview(token);
    expect(shown.status).toBe(200);
    expect(invitePreviewSchema.strict().parse(shown.body)).toMatchObject({
      workspaceName: "Team",
      inviterName: "Asha",
      role: "viewer",
    });

    const guest = await makePerson();
    const joined = await accept(guest, token);
    expect(joined.status).toBe(200);
    expect(acceptInviteResponseSchema.parse(joined.body).workspace.id).toBe(workspaceId);
    expect(await WorkspaceMember.findOne({ workspaceId, userId: guest.id })).toMatchObject({
      role: "viewer",
    });
    expect((await listInvites(owner)).body.invites).toEqual([]);
  });

  it("needs a signed-in user to accept", async () => {
    const { token } = await makeInvite();
    expect((await request(app).post("/invites/accept").send({ token })).status).toBe(401);
  });

  it("answers unknown, used, expired and revoked links in the same way", async () => {
    const used = await makeInvite();
    await accept(await makePerson(), used.token);
    const expired = await makeInvite();
    await WorkspaceInvite.updateOne({ _id: expired.invite.id }, { expiresAt: new Date() });
    const revoked = await makeInvite();
    expect((await revoke(owner, revoked.invite.id)).status).toBe(204);
    expect((await revoke(owner, revoked.invite.id)).status).toBe(404);

    const guest = await makePerson();
    for (const token of ["unknown", used.token, expired.token, revoked.token]) {
      for (const res of [await preview(token), await accept(guest, token)]) {
        expect(res.status).toBe(404);
        expect(res.body.error).toEqual({ code: "NOT_FOUND", message: INVALID_MESSAGE });
      }
    }
    expect(await memberCount(guest.id)).toBe(0);
  });

  it("lets one of ten people who race for a link join", async () => {
    const people = await Promise.all(Array.from({ length: 10 }, () => makePerson()));
    for (let round = 0; round < 20; round++) {
      await WorkspaceMember.deleteMany({ workspaceId, role: "member" });
      await WorkspaceInvite.deleteMany({});
      app = createApp(); // A new address limit for each round.
      const { token } = await makeInvite();
      const results = await Promise.all(people.map((person) => accept(person, token)));
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(results.filter((r) => r.status === 404)).toHaveLength(9);
      expect(await memberCount()).toBe(2);
    }
  });

  it("accepts a double click, but not a return after leaving", async () => {
    const { token } = await makeInvite();
    const guest = await makePerson();
    const results = await Promise.all([accept(guest, token), accept(guest, token)]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(await memberCount(guest.id)).toBe(1);

    await request(app)
      .delete(`/workspaces/${workspaceId}/leave`)
      .set("Authorization", guest.auth)
      .expect(204);
    expect((await accept(guest, token)).status).toBe(404);
    expect(await memberCount(guest.id)).toBe(0);
  });

  it("leaves the link unused when the person is already a member", async () => {
    const { token } = await makeInvite({ role: "viewer" });
    const res = await accept(owner, token);
    expect(res.status).toBe(409);
    expect(await WorkspaceMember.findOne({ workspaceId, userId: owner.id })).toMatchObject({
      role: "owner",
    });
    expect((await accept(await makePerson(), token)).status).toBe(200);
  });

  it("revokes the links of an owner who is demoted or removed", async () => {
    const second = await joinAs("owner");
    const third = await joinAs("owner");
    const tokens = [];
    for (const person of [second, third]) {
      tokens.push(createInviteResponseSchema.parse((await postInvite(person)).body).token);
    }
    const { token: kept } = await makeInvite();

    const member = `/workspaces/${workspaceId}/members`;
    await request(app)
      .patch(`${member}/${second.id}`)
      .set("Authorization", owner.auth)
      .send({ role: "member" })
      .expect(204);
    await request(app).delete(`${member}/${third.id}`).set("Authorization", owner.auth).expect(204);

    for (const token of tokens) expect((await preview(token)).status).toBe(404);
    expect((await preview(kept)).status).toBe(200);
  });
});

describe("invite safety", () => {
  it("never writes the token to the logs", async () => {
    const stream = (logger as unknown as Record<symbol, { write: (line: string) => boolean }>)[
      symbols.streamSym
    ]!;
    const lines: string[] = [];
    vi.spyOn(stream, "write").mockImplementation((line) => {
      lines.push(line);
      return true;
    });
    logger.level = "info";
    try {
      app = createApp();
      const { token } = await makeInvite();
      await preview(token);
      await accept(await makePerson(), token);
      expect(lines.join("")).toContain("/invites/accept");
      expect(lines.join("")).not.toContain(token);
    } finally {
      logger.level = "silent";
    }
  });

  it("limits how many links one address can try", async () => {
    const statuses = [];
    for (let i = 0; i <= env.INVITE_RATE_LIMIT_MAX; i++) {
      statuses.push((await preview("guess")).status);
    }
    expect(statuses.slice(0, -1).every((status) => status === 404)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });
});
