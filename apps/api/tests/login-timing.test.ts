import { verify } from "@node-rs/argon2";
import request from "supertest";
import { expect, it, vi } from "vitest";
import { createApp } from "../src/app";

vi.mock("@node-rs/argon2", async (importOriginal) => {
  const original = await importOriginal<typeof import("@node-rs/argon2")>();
  return { ...original, verify: vi.fn(original.verify) };
});

// Without this, a fast answer tells an attacker that the email has no account.
it("does the same slow password check for an unknown email", async () => {
  const res = await request(createApp())
    .post("/auth/login")
    .send({ email: "nobody@test.local", password: "Password123!" });

  expect(res.status).toBe(401);
  expect(res.body.error.message).toBe("Invalid credentials");
  expect(verify).toHaveBeenCalledTimes(1);
  await expect(vi.mocked(verify).mock.results[0]!.value).resolves.toBe(false);
});
