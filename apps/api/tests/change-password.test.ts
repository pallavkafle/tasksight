import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { Session } from "../src/models/Session";
import * as service from "../src/modules/auth/service";

const OLD = "Password123!";
const NEW = "Better-password-9";

let app = createApp();
let email: string;
let token: string;
let counter = 0;

const login = (password: string) => request(app).post("/auth/login").send({ email, password });
const change = (currentPassword: string, newPassword: string, auth = `Bearer ${token}`) =>
  request(app)
    .post("/auth/change-password")
    .set("Authorization", auth)
    .send({ currentPassword, newPassword });
const me = (accessToken: string) =>
  request(app).get("/auth/me").set("Authorization", `Bearer ${accessToken}`);

beforeEach(async () => {
  app = createApp();
  email = `change_${counter++}@test.local`;
  const res = await request(app)
    .post("/auth/register")
    .send({ name: "Test", email, password: OLD });
  token = res.body.accessToken;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /auth/change-password", () => {
  it("changes the password and signs out the other devices", async () => {
    const other = (await login(OLD)).body.accessToken;

    expect((await change(OLD, NEW)).status).toBe(204);
    expect((await me(token)).status).toBe(200);
    expect((await me(other)).status).toBe(401);
    expect((await login(OLD)).status).toBe(401);
    expect((await login(NEW)).status).toBe(200);
  });

  // 400 and not 401, because the web app treats 401 as "this session is over".
  it("refuses a wrong current password and changes nothing", async () => {
    const other = (await login(OLD)).body.accessToken;
    const res = await change("wrong-password", NEW);
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([
      { path: "currentPassword", message: "This is not your current password" },
    ]);
    expect((await me(other)).status).toBe(200);
    expect((await login(OLD)).status).toBe(200);
  });

  it("refuses a short or unchanged password and signed-out requests", async () => {
    expect((await change(OLD, "short")).status).toBe(400);
    expect((await change(OLD, OLD)).status).toBe(400);
    expect((await change(OLD, NEW, "")).status).toBe(401);
    expect((await login(OLD)).status).toBe(200);
  });

  it("limits guesses of the current password", async () => {
    const statuses = [];
    for (let i = 0; i < 21; i++) statuses.push((await change("wrong-password", NEW)).status);
    expect(statuses.slice(0, 20)).toEqual(Array(20).fill(400));
    expect(statuses[20]).toBe(429);
  });

  it("does not let a sign-in with the old password slip through during the change", async () => {
    const user = (await me(token)).body.user;
    const { sid } = (await Session.findOne({ userId: user.id }))!;
    // The password changes after the sign-in has checked the old one, but before it has a session.
    const save = Session.prototype.save;
    vi.spyOn(Session.prototype, "save").mockImplementationOnce(async function (
      this: InstanceType<typeof Session>,
      ...args: Parameters<typeof save>
    ) {
      await service.changePassword(user.id, sid, { currentPassword: OLD, newPassword: NEW });
      return save.apply(this, args);
    });

    expect((await login(OLD)).status).toBe(401);
    expect(await Session.countDocuments({ userId: user.id })).toBe(1);
  });
});
