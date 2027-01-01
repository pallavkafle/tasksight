import { SignJWT } from "jose";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { env } from "../src/config/env";
import { Session } from "../src/models/Session";
import { User } from "../src/models/User";
import { verifyAccessToken } from "../src/modules/auth/tokens";

const DAY = 86_400_000;
const PASSWORD = "Password123!";

let app = createApp();
let email: string;
let userId: string;
let counter = 0;

interface Login {
  cookie: string;
  token: string;
}

function cookieOf(res: request.Response): string {
  const cookies = res.headers["set-cookie"] as string[] | undefined;
  const found = cookies?.find((cookie) => cookie.startsWith("refreshToken="));
  if (!found) throw new Error("Missing refreshToken cookie");
  return found.split(";")[0]!;
}

async function login(): Promise<Login> {
  const res = await request(app).post("/auth/login").send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return { cookie: cookieOf(res), token: res.body.accessToken };
}

const refresh = (cookie: string) => request(app).post("/auth/refresh").set("Cookie", cookie);
const me = (token: string) => request(app).get("/auth/me").set("Authorization", `Bearer ${token}`);
const sidOf = (cookie: string) => cookie.slice("refreshToken=".length).split(".")[0]!;

// Makes every earlier refresh look older, instead of waiting for the grace period to pass.
async function passGracePeriod(cookie: string): Promise<void> {
  const session = await Session.findOne({ sid: sidOf(cookie) });
  if (!session) throw new Error("Session not found");
  for (const used of session.recent) {
    used.usedAt = new Date(used.usedAt.getTime() - (env.REFRESH_GRACE_SECONDS + 1) * 1000);
  }
  await session.save();
}

beforeAll(() => Session.init());

beforeEach(async () => {
  app = createApp();
  email = `session_${counter++}@test.local`;
  const res = await request(app)
    .post("/auth/register")
    .send({ name: "Test", email, password: PASSWORD });
  userId = res.body.user.id;
  await Session.deleteMany({});
});

describe("refreshing with several tabs", () => {
  it("keeps eight tabs with the same cookie signed in", async () => {
    const { cookie } = await login();
    const tabs = await Promise.all(Array.from({ length: 8 }, () => refresh(cookie)));
    expect(tabs.map((res) => res.status)).toEqual(Array(8).fill(200));

    // All tabs share one cookie jar, so they must receive the same new cookie.
    const cookies = new Set(tabs.map(cookieOf));
    expect(cookies.size).toBe(1);
    expect((await refresh([...cookies][0]!)).status).toBe(200);
  });

  it("gives a late tab and a retry after a lost reply the current cookie", async () => {
    const { cookie: first } = await login();
    const second = cookieOf(await refresh(first));
    expect(cookieOf(await refresh(first))).toBe(second);
    const third = cookieOf(await refresh(second));
    expect(cookieOf(await refresh(first))).toBe(third);
  });
});

describe("a stolen cookie", () => {
  it("is caught even when the thief has refreshed twice", async () => {
    const victim = await login();
    const otherDevice = await login();
    const thief1 = await refresh(victim.cookie);
    const thief2 = await refresh(cookieOf(thief1));
    await passGracePeriod(victim.cookie);

    expect((await refresh(victim.cookie)).status).toBe(401);
    expect((await refresh(cookieOf(thief2))).status).toBe(401);
    expect((await me(thief2.body.accessToken)).status).toBe(401);
    expect((await refresh(otherDevice.cookie)).status).toBe(200);
  });

  it("is caught at the next refresh when it was used inside the grace period", async () => {
    const victim = await login();
    const thief = cookieOf(await refresh(victim.cookie));
    const victimNext = cookieOf(await refresh(victim.cookie));
    const thiefNext = cookieOf(await refresh(thief));
    await passGracePeriod(victim.cookie);

    expect((await refresh(victimNext)).status).toBe(401);
    expect((await refresh(thiefNext)).status).toBe(401);
  });
});

describe("ending sessions", () => {
  it("refuses the access token on the next request after signing out", async () => {
    const { cookie, token } = await login();
    expect((await me(token)).status).toBe(200);
    await request(app).post("/auth/logout").set("Cookie", cookie).expect(204);
    expect((await me(token)).status).toBe(401);
    expect((await refresh(cookie)).status).toBe(401);
  });

  it("signs out when another tab has already refreshed the cookie", async () => {
    const { cookie } = await login();
    const newer = cookieOf(await refresh(cookie));
    await request(app).post("/auth/logout").set("Cookie", cookie).expect(204);
    expect((await refresh(newer)).status).toBe(401);
  });

  it("ends after 14 days without use", async () => {
    const { cookie, token } = await login();
    const session = await Session.findOne({ sid: sidOf(cookie) });
    expect(session!.expiresAt.getTime() - Date.now()).toBeCloseTo(14 * DAY, -4);

    // The database removes expired sessions about once a minute, so the code has to check too.
    await Session.updateOne({ sid: sidOf(cookie) }, { expiresAt: new Date(Date.now() - 1) });
    expect((await me(token)).status).toBe(401);
    expect((await refresh(cookie)).status).toBe(401);
  });

  it("never lasts longer than 90 days", async () => {
    const { cookie } = await login();
    const session = await Session.findOne({ sid: sidOf(cookie) });
    expect(session!.maxExpiresAt.getTime() - Date.now()).toBeCloseTo(90 * DAY, -4);

    const end = new Date(Date.now() + DAY);
    await Session.updateOne({ sid: sidOf(cookie) }, { maxExpiresAt: end });
    const res = await refresh(cookie);
    expect(res.status).toBe(200);
    expect((await Session.findOne({ sid: sidOf(cookie) }))!.expiresAt).toEqual(end);
    const setCookie = (res.headers["set-cookie"] as unknown as string[])[0]!;
    const expires = Date.parse(/Expires=([^;]+)/.exec(setCookie)![1]!);
    expect(expires).toBeLessThanOrEqual(end.getTime());
  });

  it("keeps ten devices and ends the least recently used one", async () => {
    const oldest = await login();
    const second = await login();
    for (let i = 0; i < 8; i++) await login();
    expect((await refresh(oldest.cookie)).status).toBe(200);

    await login();
    expect(await Session.countDocuments({ userId })).toBe(10);
    expect((await refresh(oldest.cookie)).status).toBe(200);
    expect((await refresh(second.cookie)).status).toBe(401);
  });
});

describe("what is stored and accepted", () => {
  it("stores the device name, but no secret and no address", async () => {
    const res = await request(app)
      .post("/auth/login")
      .set(
        "User-Agent",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
      )
      .send({ email, password: PASSWORD });
    const secret = cookieOf(res).split(".")[1]!;
    const stored = await Session.findOne({ userId }).lean();
    expect(stored!.device).toBe("Chrome on Windows");
    expect(JSON.stringify(stored)).not.toContain(secret);
    expect(JSON.stringify(stored)).not.toMatch(/127\.0\.0\.1/);
  });

  it("refuses cookies and access tokens from before this version", async () => {
    await User.collection.updateOne({ email }, { $set: { refreshTokens: [{ tokenHash: "x" }] } });
    expect((await refresh(`refreshToken=${"a".repeat(64)}`)).status).toBe(401);
    await request(app).post("/auth/logout").set("Cookie", "refreshToken=old").expect(204);

    const key = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
    const withoutSession = await new SignJWT({ sub: userId })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("15m")
      .sign(key);
    expect((await me(withoutSession)).status).toBe(401);
    expect((await login()).token).toEqual(expect.any(String));
  });

  it("accepts only the signing method it uses itself", async () => {
    const key = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
    const sign = (alg: string) =>
      new SignJWT({ sub: userId, sid: "s" })
        .setProtectedHeader({ alg })
        .setExpirationTime("15m")
        .sign(key);
    await expect(verifyAccessToken(await sign("HS256"))).resolves.toEqual({ userId, sid: "s" });
    await expect(verifyAccessToken(await sign("HS512"))).rejects.toThrow("Invalid or expired");
  });
});
