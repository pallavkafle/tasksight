import { z } from "zod";

// Trimmed and lowercased before validation so "A@B.com " and "a@b.com" are the same user.
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password must be at most 128 characters");

export const nameSchema = z.string().trim().min(1, "Name is required").max(80);

export const registerSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
});
export type RegisterInput = z.infer<typeof registerSchema>;

// Login does not enforce password rules, only that something was sent.
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required"),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password").max(128),
    newPassword: passwordSchema,
  })
  .refine((input) => input.newPassword !== input.currentPassword, {
    path: ["newPassword"],
    message: "Choose a different password",
  });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

// Raise this when the meaning of the AI notice changes. Everyone is then asked again.
export const AI_CONSENT_VERSION = 1;

export const setAiConsentSchema = z.object({
  accepted: z.boolean(),
  // The notice the person was shown.
  version: z.number().int(),
});
export type SetAiConsentInput = z.infer<typeof setAiConsentSchema>;

// The only user fields the API ever returns (never _id, passwordHash, refreshTokens).
export const userSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  // The AI notice this person agreed to, or null.
  aiConsentVersion: z.number().int().nullable(),
});
export type User = z.infer<typeof userSchema>;

// Response of register, login and refresh. The refresh token is a cookie, never in the body.
export const authResponseSchema = z.object({
  accessToken: z.string(),
  user: userSchema,
});
export type AuthResponse = z.infer<typeof authResponseSchema>;

// Response of GET /auth/me and PUT /auth/me/ai-consent.
export const meResponseSchema = z.object({ user: userSchema });
export type MeResponse = z.infer<typeof meResponseSchema>;

// One signed-in device.
export const sessionSchema = z.object({
  id: z.string(),
  device: z.string(),
  createdAt: z.string(),
  lastUsedAt: z.string(),
  current: z.boolean(),
});
export type Session = z.infer<typeof sessionSchema>;

// Response of GET /auth/sessions.
export const sessionListSchema = z.object({ sessions: z.array(sessionSchema) });
export type SessionList = z.infer<typeof sessionListSchema>;

// Response of GET /health.
export const healthResponseSchema = z.object({
  status: z.literal("ok"),
  uptime: z.number(),
  version: z.string(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;
