import "dotenv/config";
import { z } from "zod";

/**
 * Environment variables are validated once, at startup.
 *
 * Why this exists:
 * - A missing/invalid PORT should crash the process immediately with a clear
 *   message instead of producing confusing errors later at runtime.
 * - The rest of the code imports the typed `env` object, so it never has to
 *   deal with `string | undefined` or parse strings itself.
 */
const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().positive().max(65_535).default(4000),
  HOST: z.string().min(1).default("0.0.0.0"),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  RATE_LIMIT_WINDOW_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  TRUST_PROXY: z.enum(["true", "false"]).default("false"),
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .refine(
      (value) =>
        value.startsWith("postgresql://") || value.startsWith("postgres://"),
      "DATABASE_URL must be a PostgreSQL connection string",
    ),
  JWT_ACCESS_SECRET: z.string().min(16).default("dev-access-secret-change-me"),
  JWT_REFRESH_SECRET: z.string().min(16).default("dev-refresh-secret-change-me"),
  JWT_ACCESS_EXPIRES_IN: z.string().default("15m"),
  JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),
  AUTH_COOKIE_SECURE: z.enum(["true", "false"]).default("false"),

  // Phase 5: voice / AI receptionist runtime
  OLLAMA_BASE_URL: z.string().url().default("http://127.0.0.1:11434"),
  OLLAMA_MODEL: z.string().min(1).default("qwen3.5:2b"),
  VOICE_SYSTEM_PROMPT: z.string().optional(),
  // Optional LiveKit (browser WebRTC transport). Leave empty to use the built-in
  // browser voice pipeline over WebSocket.
  LIVEKIT_URL: z.string().optional().default(""),
  LIVEKIT_API_KEY: z.string().optional().default(""),
  LIVEKIT_API_SECRET: z.string().optional().default(""),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((issue) => `  - ${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("\n");

  // The logger is not available yet (it depends on env), so plain console is
  // the correct tool here. This is the one place where startup fails loudly.
  console.error(`Invalid environment configuration:\n${issues}`);
  process.exit(1);
}

const raw = parsed.data;

const corsOrigins = raw.CORS_ORIGINS.split(",")
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0);

export const env = {
  nodeEnv: raw.NODE_ENV,
  isDevelopment: raw.NODE_ENV === "development",
  isTest: raw.NODE_ENV === "test",
  isProduction: raw.NODE_ENV === "production",
  port: raw.PORT,
  host: raw.HOST,
  corsOrigins,
  logLevel: raw.LOG_LEVEL,
  rateLimitWindowMs: raw.RATE_LIMIT_WINDOW_MS,
  rateLimitMax: raw.RATE_LIMIT_MAX,
  trustProxy: raw.TRUST_PROXY === "true",
  databaseUrl: raw.DATABASE_URL,
  jwtAccessSecret: raw.JWT_ACCESS_SECRET,
  jwtRefreshSecret: raw.JWT_REFRESH_SECRET,
  jwtAccessExpiresIn: raw.JWT_ACCESS_EXPIRES_IN,
  jwtRefreshExpiresIn: raw.JWT_REFRESH_EXPIRES_IN,
  authCookieSecure: raw.AUTH_COOKIE_SECURE === "true",
  ollamaBaseUrl: raw.OLLAMA_BASE_URL.replace(/\/+$/, ""),
  ollamaModel: raw.OLLAMA_MODEL,
  voiceSystemPrompt: raw.VOICE_SYSTEM_PROMPT?.trim() || "",
  livekitUrl: raw.LIVEKIT_URL?.trim() || "",
  livekitApiKey: raw.LIVEKIT_API_KEY?.trim() || "",
  livekitApiSecret: raw.LIVEKIT_API_SECRET?.trim() || "",
} as const;

export type Env = typeof env;
