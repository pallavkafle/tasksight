import { z } from "zod";

// Tests set NODE_ENV=test and pass env vars in-process, so skip .env loading there.
if (process.env.NODE_ENV !== "test") {
  try {
    process.loadEnvFile();
  } catch {
    // no .env file: fine
  }
}

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(4000),
    CORS_ORIGIN: z.string().default("http://localhost:3000"),
    APP_VERSION: z.string().default("0.0.0"),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(3000),
    RATE_LIMIT_USER_MAX: z.coerce.number().int().positive().default(600),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
    RATE_LIMIT_ENABLED: z.enum(["true", "false"]).default("true"),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(1500),
    AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
    AUTH_BRUTE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
    AUTH_BRUTE_ADDRESS_MAX: z.coerce.number().int().positive().default(50),
    AUTH_BRUTE_ACCOUNT_MAX: z.coerce.number().int().positive().default(100),
    AUTH_BRUTE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
    SIGNUP_LIMIT_MAX: z.coerce.number().int().positive().default(10),
    SIGNUP_LIMIT_TOTAL_MAX: z.coerce.number().int().positive().default(50),
    SIGNUP_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(3600000),
    INVITE_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
    INVITE_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
    MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
    JWT_ACCESS_SECRET: z.string().default(""),
    TRUST_PROXY_HOPS: z.coerce.number().int().nonnegative().default(1),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(14),
    SESSION_MAX_DAYS: z.coerce.number().int().positive().default(90),
    REFRESH_GRACE_SECONDS: z.coerce.number().int().nonnegative().default(10),

    // LLM. The key is optional: without it a call returns its saved sample, or fails if it has none.
    GEMINI_API_KEY: z.string().trim().default(""),
    GEMINI_TEXT_MODEL: z.string().min(1).default("gemini-3.1-flash-lite"),
    GEMINI_FALLBACK_MODEL: z.string().min(1).default("gemini-3.5-flash-lite"),
    GEMINI_EMBED_MODEL: z.string().min(1).default("gemini-embedding-001"),
    EVAL_GEMMA_MODEL: z.string().trim().default("gemma-4-31b-it"),
    GROQ_API_KEY: z.string().trim().default(""),
    EVAL_GROQ_MODEL: z.string().trim().default("openai/gpt-oss-120b"),
    EMBED_DIMENSIONS: z.coerce.number().int().positive().default(768),
    VECTOR_INDEX_NAME: z.string().min(1).default("rag_chunks_vector"),
    ASK_TOP_K: z.coerce.number().int().positive().default(5),
    EMBED_WORKER_ENABLED: z.enum(["true", "false"]).default("true"),
    EMBED_WORKER_INTERVAL_MS: z.coerce.number().int().positive().default(10000),
    EMBED_LEASE_SECONDS: z.coerce.number().int().positive().default(300),
    LLM_TEXT_RPM: z.coerce.number().int().positive().default(15),
    LLM_TEXT_RPD: z.coerce.number().int().positive().default(500),
    LLM_FALLBACK_RPM: z.coerce.number().int().positive().default(5),
    LLM_FALLBACK_RPD: z.coerce.number().int().positive().default(20),
    LLM_EMBED_RPM: z.coerce.number().int().positive().default(100),
    LLM_EMBED_RPD: z.coerce.number().int().positive().default(1000),
    LLM_RETRY_ATTEMPTS: z.coerce.number().int().min(1).max(6).default(3),
    LLM_RETRY_BASE_MS: z.coerce.number().int().positive().default(500),
    LLM_CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(3600),
    LLM_CACHE_MAX_ENTRIES: z.coerce.number().int().positive().default(500),
    LLM_USER_DAILY_QUOTA: z.coerce.number().int().positive().default(30),
    LLM_USER_DAILY_EMBEDS: z.coerce.number().int().positive().default(200),
    AI_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
    AI_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(600000),
    AGENT_PROPOSAL_TTL_MINUTES: z.coerce.number().int().positive().default(10),
  })
  .superRefine((values, ctx) => {
    if (values.NODE_ENV === "production" && values.JWT_ACCESS_SECRET.length < 32) {
      ctx.addIssue({
        code: "custom",
        path: ["JWT_ACCESS_SECRET"],
        message: "Must be at least 32 characters in production",
      });
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:");
  for (const issue of parsed.error.issues) {
    console.error(`  ${issue.path.join(".")}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = parsed.data;
export const corsOrigins = env.CORS_ORIGIN.split(",")
  .map((o) => o.trim())
  .filter(Boolean);
