import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { sessionListSchema } from "@tasksight/shared";
import { createApp } from "../src/app";
import { Session } from "../src/models/Session";
import { startSession } from "../src/modules/auth/sessions";
import { makePerson, type Person } from "./helpers/people";

const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";

const app = createApp();
let person: Person;

const list = (by: Person) => request(app).get("/auth/sessions").set("Authorization", by.auth);
const end = (by: Person, id: string) =>
  request(app).delete(`/auth/sessions/${id}`).set("Authorization", by.auth);
const endOthers = (by: Person) =>
  request(app).post("/auth/sessions/revoke-others").set("Authorization", by.auth);

async function sessionsOf(by: Person) {
  const res = await list(by);
  expect(res.status).toBe(200);
  return sessionListSchema.parse(res.body).sessions;
}

beforeEach(async () => {
  person = await makePerson();
});

describe("listing devices", () => {
  it("marks the current device and shows no secrets", async () => {
    const { sid } = await startSession(person.id, FIREFOX);
    const res = await list(person);
    const sessions = sessionListSchema.parse(res.body).sessions;
    expect(sessions.map((s) => [s.device, s.current])).toEqual([
      ["Firefox on Linux", false],
      ["Unknown device", true],
    ]);
    expect(Object.keys(res.body.sessions[0]).sort()).toEqual([
      "createdAt",
      "current",
      "device",
      "id",
      "lastUsedAt",
    ]);
    expect(JSON.stringify(res.body)).not.toContain(sid);
  });

  it("leaves out expired sessions and other people's sessions", async () => {
    await makePerson("Someone else");
    const { sid } = await startSession(person.id, FIREFOX);
    await Session.updateOne({ sid }, { expiresAt: new Date(Date.now() - 1) });
    expect(await sessionsOf(person)).toHaveLength(1);
  });
});

describe("ending devices", () => {
  it("signs the device out on its next request", async () => {
    const { sid } = await startSession(person.id, FIREFOX);
    const other = (await sessionsOf(person)).find((s) => !s.current)!;
    expect((await end(person, other.id)).status).toBe(204);
    expect(await Session.exists({ sid })).toBeNull();
    expect(await sessionsOf(person)).toHaveLength(1);
    expect((await end(person, other.id)).status).toBe(404);
  });

  it("cannot end another person's session", async () => {
    const victim = await makePerson("Victim");
    const [session] = await sessionsOf(victim);
    expect((await end(person, session!.id)).status).toBe(404);
    expect((await endOthers(person)).status).toBe(204);
    expect(await sessionsOf(victim)).toHaveLength(1);
  });

  it("ends every other device but keeps this one", async () => {
    await startSession(person.id, FIREFOX);
    await startSession(person.id, FIREFOX);
    expect((await endOthers(person)).status).toBe(204);
    const sessions = await sessionsOf(person);
    expect(sessions.map((s) => s.current)).toEqual([true]);
  });

  it("needs a signed-in user and a valid id", async () => {
    expect((await request(app).get("/auth/sessions")).status).toBe(401);
    expect((await request(app).post("/auth/sessions/revoke-others")).status).toBe(401);
    expect((await request(app).delete(`/auth/sessions/${person.id}`)).status).toBe(401);
    expect((await end(person, "abc")).status).toBe(404);
  });
});
