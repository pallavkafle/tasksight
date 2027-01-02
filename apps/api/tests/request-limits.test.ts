import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { createApp } from "../src/app";
import { env } from "../src/config/env";

const PASSWORD = "Password123!";
const original = { ...env };
let app: Express;
let counter = 0;

// Tests run with TRUST_PROXY_HOPS=1, so this header is the visitor's address.
const from = (address: string) => ({ "X-Forwarded-For": address });
const email = (name: string) => `${name}@example.com`;
const nextAddress = () => `10.1.${Math.floor(counter / 250)}.${(counter++ % 250) + 1}`;

const signUp = (name: string, address = nextAddress()) =>
  request(app)
    .post("/auth/register")
    .set(from(address))
    .send({ name, email: email(name), password: PASSWORD });

const signIn = (name: string, password: string, address: string) =>
  request(app)
    .post("/auth/login")
    .set(from(address))
    .send({ email: email(name), password });

type Auth = { Authorization: string };

async function person(name: string): Promise<Auth> {
  const res = await signUp(name).expect(201);
  return { Authorization: `Bearer ${res.body.accessToken as string}` };
}

/** The statuses of several requests, one after the other. */
async function statuses(times: number, send: () => request.Test): Promise<number[]> {
  const all: number[] = [];
  for (let i = 0; i < times; i++) all.push((await send()).status);
  return all;
}

beforeEach(() => {
  Object.assign(env, {
    RATE_LIMIT_MAX: 1000,
    RATE_LIMIT_USER_MAX: 5,
    AUTH_RATE_LIMIT_MAX: 1000,
    AUTH_BRUTE_LIMIT_MAX: 3,
    AUTH_BRUTE_ADDRESS_MAX: 6,
    AUTH_BRUTE_ACCOUNT_MAX: 8,
    SIGNUP_LIMIT_MAX: 3,
    SIGNUP_LIMIT_TOTAL_MAX: 5,
    AI_RATE_LIMIT_MAX: 3,
  });
  app = createApp();
});
afterEach(() => {
  Object.assign(env, original);
});

describe("requests by signed-in people", () => {
  it("keeps two people behind one address apart", async () => {
    const [ana, ben] = [await person("ana"), await person("ben")];
    const me = (who: Auth) => () =>
      request(app)
        .get("/auth/me")
        .set({ ...who, ...from("10.9.0.1") });

    expect(await statuses(6, me(ana))).toEqual([200, 200, 200, 200, 200, 429]);
    expect((await me(ben)()).status).toBe(200);
  });

  it("follows one person across addresses", async () => {
    const ana = await person("ana");
    const me = () =>
      request(app)
        .get("/auth/me")
        .set({ ...ana, ...from(nextAddress()) });
    expect(await statuses(6, me)).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it("limits AI requests per person", async () => {
    const [ana, ben] = [await person("ana"), await person("ben")];
    const usage = (who: Auth) => () =>
      request(app)
        .get("/ai/usage")
        .set({ ...who, ...from("10.9.0.1") });

    expect(await statuses(4, usage(ana))).toEqual([200, 200, 200, 429]);
    expect((await usage(ben)()).status).toBe(200);
  });

  it("does not let a fake token use up somebody else's requests", async () => {
    const ana = await person("ana");
    const [head, body] = ana.Authorization.slice(7).split(".");
    const fake = { Authorization: `Bearer ${head}.${body}.${"A".repeat(43)}` };
    const me = (who: Auth) => () => request(app).get("/auth/me").set(who);

    expect(await statuses(8, me(fake))).toEqual(Array(8).fill(401));
    expect((await me(ana)()).status).toBe(200);
  });
});

describe("password guesses", () => {
  it("blocks the account that is being guessed, not others at the same address", async () => {
    await person("ana");
    await person("ben");
    const guess = () => signIn("ana", "wrong", "10.9.0.1");

    expect(await statuses(4, guess)).toEqual([401, 401, 401, 429]);
    expect((await signIn("ana", PASSWORD, "10.9.0.1")).status).toBe(429);
    expect((await signIn("ben", PASSWORD, "10.9.0.1")).status).toBe(200);
    expect((await signIn("ana", PASSWORD, "10.9.0.2")).status).toBe(200);
  });

  it("stops one address that tries many accounts", async () => {
    let i = 0;
    const guess = () => signIn(`nobody${i++}`, "wrong", "10.9.0.1");
    expect(await statuses(7, guess)).toEqual([...Array(6).fill(401), 429]);
  });

  it("stops many addresses that try one account", async () => {
    const guess = () => signIn("ana", "wrong", nextAddress());
    expect(await statuses(9, guess)).toEqual([...Array(8).fill(401), 429]);
  });

  it("treats different spellings of an email as one account", async () => {
    const spellings = ["ana@example.com", "ANA@example.com", " ana@example.com", "Ana@Example.com"];
    const guess = () =>
      request(app)
        .post("/auth/login")
        .set(from("10.9.0.1"))
        .send({ email: spellings.shift(), password: "wrong" });
    expect(await statuses(4, guess)).toEqual([401, 401, 401, 429]);
  });

  it("counts a sign-in for the account it tries, even when sent with other people's tokens", async () => {
    const tokens: Auth[] = [];
    for (const name of ["ana", "cat", "dan", "eve"]) tokens.push(await person(name));
    const guess = () => signIn("ben", "wrong", "10.9.0.1").set(tokens.pop()!);
    expect(await statuses(4, guess)).toEqual([401, 401, 401, 429]);
  });

  it("counts a password change for the signed-in person, even when the body names others", async () => {
    const ana = await person("ana");
    let i = 0;
    const change = () =>
      request(app)
        .post("/auth/change-password")
        .set({ ...ana, ...from("10.9.0.2") })
        .send({
          currentPassword: "wrong",
          newPassword: "Other-password-1",
          email: email(`x${i++}`),
          password: "x",
        });
    expect(await statuses(4, change)).toEqual([400, 400, 400, 429]);
  });

  it("holds when the guesses are sent at the same time", async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, () => signIn("ana", "wrong", "10.9.0.1")),
    );
    expect(results.filter((res) => res.status === 401)).toHaveLength(3);
  });

  it("never counts a correct password", async () => {
    await person("ana");
    expect(await statuses(10, () => signIn("ana", PASSWORD, "10.9.0.1"))).toEqual(
      Array(10).fill(200),
    );
  });
});

describe("new accounts", () => {
  it("counts successful sign-ups per address, and attempts with a taken email", async () => {
    await signUp("ana", "10.9.0.1").expect(201);
    await signUp("ana", "10.9.0.1").expect(409);
    await signUp("ben", "10.9.0.1").expect(201);
    await signUp("cat", "10.9.0.1").expect(429);
    await signUp("cat", "10.9.0.2").expect(201);
  });

  it("does not count a form that was filled in wrongly", async () => {
    const invalid = () =>
      request(app).post("/auth/register").set(from("10.9.0.1")).send({ name: "x", email: "x" });
    expect(await statuses(5, invalid)).toEqual(Array(5).fill(400));
    await signUp("ana", "10.9.0.1").expect(201);
  });

  it("has a total for everyone together", async () => {
    let i = 0;
    expect(await statuses(6, () => signUp(`person${i++}`))).toEqual([...Array(5).fill(201), 429]);
  });
});
