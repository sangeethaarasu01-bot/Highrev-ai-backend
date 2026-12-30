import { z } from "zod";
import { isConfiguredApiKey } from "./ai-secrets.js";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  MONGODB_URI: z
    .string()
    .min(1, "MONGODB_URI is required")
    .refine(
      (value) =>
        value.startsWith("mongodb://") || value.startsWith("mongodb+srv://"),
      { message: "MONGODB_URI must be a valid MongoDB connection string" },
    ),
  FRONTEND_URL: z
    .string()
    .url({ message: "FRONTEND_URL must be a valid URL" }),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  SESSION_COOKIE_NAME: z.string().min(1).default("highrev_session"),
  SESSION_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(60 * 60 * 24 * 7),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  RATE_LIMIT_REGISTER_MAX: z.coerce.number().int().positive().default(5),
  RATE_LIMIT_LOGIN_MAX: z.coerce.number().int().positive().default(10),
  MONGODB_MAX_POOL_SIZE: z.coerce.number().int().positive().default(20),
  MONGODB_MIN_POOL_SIZE: z.coerce.number().int().min(0).default(0),
  MONGODB_SERVER_SELECTION_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(10_000),
  MONGODB_SOCKET_TIMEOUT_MS: z.coerce.number().int().positive().default(45_000),
  DATABASE_AUTO_INDEX: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  SALESFORCE_CLIENT_ID: z.string().min(1),
  SALESFORCE_CLIENT_SECRET: z.string().min(1),
  SALESFORCE_OAUTH_CALLBACK_URL: z.string().url(),
  SALESFORCE_OAUTH_SUCCESS_REDIRECT_URL: z
    .string()
    .url()
    .optional(),
  SALESFORCE_OAUTH_SCOPES: z
    .string()
    .min(1)
    .default("api refresh_token"),
  SALESFORCE_API_VERSION: z
    .string()
    .regex(/^\d+\.\d+$/, "SALESFORCE_API_VERSION must look like 59.0")
    .default("59.0"),
  SALESFORCE_OAUTH_STATE_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(600),
  SALESFORCE_ACCESS_TOKEN_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(3600),
  SALESFORCE_TOKEN_ENCRYPTION_KEY: z
    .string()
    .min(1)
    .refine((value) => Buffer.from(value, "base64").length === 32, {
      message: "SALESFORCE_TOKEN_ENCRYPTION_KEY must be 32 bytes base64-encoded",
    }),
  RATE_LIMIT_SALESFORCE_CONNECT_MAX: z.coerce
    .number()
    .int()
    .positive()
    .default(20),
  SALESFORCE_METADATA_CONCURRENCY: z.coerce
    .number()
    .int()
    .positive()
    .default(5),
  SALESFORCE_METADATA_MAX_RETRIES: z.coerce
    .number()
    .int()
    .positive()
    .default(4),
  RATE_LIMIT_SALESFORCE_METADATA_EXTRACT_MAX: z.coerce
    .number()
    .int()
    .positive()
    .default(10),
  SALESFORCE_APEX_MAX_SOURCE_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(1_048_576),
  SALESFORCE_FLOW_MAX_METADATA_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(1_048_576),
  GOOGLE_CLIENT_ID: z
    .string()
    .min(1)
    .transform((value) => value.trim()),
  GOOGLE_CLIENT_SECRET: z
    .string()
    .min(1)
    .transform((value) => value.trim()),
  GOOGLE_OAUTH_CALLBACK_URL: z.string().url().optional(),
  GOOGLE_OAUTH_STATE_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(600),
  EMAIL_PROVIDER: z.enum(["resend", "console"]).default("console"),
  RESEND_API_KEY: z.string().min(1).optional(),
  EMAIL_FROM: z.string().min(3).optional(),
  PASSWORD_RESET_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(60 * 60),
  EMAIL_VERIFICATION_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(60 * 60 * 24),
  RATE_LIMIT_PASSWORD_RESET_MAX: z.coerce.number().int().positive().default(5),
  SALESFORCE_CONNECTION_LIMIT: z.coerce.number().int().positive().default(2),
  SALESFORCE_METADATA_READ_BATCH_SIZE: z.coerce
    .number()
    .int()
    .positive()
    .max(50)
    .default(10),
  AI_PROVIDER: z
    .string()
    .optional()
    .transform((value) => value?.trim().toLowerCase() || "anthropic")
    .pipe(z.enum(["openrouter", "anthropic"])),
  OPENROUTER_API_KEY: z.string().min(1).optional(),
  OPENROUTER_MODEL: z.string().min(1).optional(),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  ANTHROPIC_MODEL: z.string().min(1).default("claude-sonnet-4-20250514"),
  ORGANIZATION_ANALYSIS_MAX_CONTEXT_CHARS: z.coerce
    .number()
    .int()
    .positive()
    .default(120_000),
  ORGANIZATION_ANALYSIS_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(90_000),
  ORGANIZATION_ANALYSIS_MAX_PROVIDER_RETRIES: z.coerce
    .number()
    .int()
    .min(0)
    .max(5)
    .default(2),
  ORGANIZATION_ANALYSIS_RETRY_BASE_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(8_000)
    .default(400),
  PROJECT_DOCUMENT_STORAGE_DIR: z
    .string()
    .min(1)
    .default("data/project-documents"),
  PROJECT_MAX_FILE_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(10_485_760),
  PROJECT_MAX_DOCUMENTS: z.coerce
    .number()
    .int()
    .positive()
    .max(50)
    .default(10),
  PROJECT_ANALYSIS_MAX_CONTEXT_CHARS: z.coerce
    .number()
    .int()
    .positive()
    .default(80_000),
  PROJECT_ANALYSIS_MAX_CHUNKS: z.coerce
    .number()
    .int()
    .positive()
    .max(20)
    .default(8),
  RATE_LIMIT_PROJECT_CREATE_MAX: z.coerce
    .number()
    .int()
    .positive()
    .default(20),
}).transform((value) => ({
  ...value,
  SALESFORCE_OAUTH_SUCCESS_REDIRECT_URL:
    value.SALESFORCE_OAUTH_SUCCESS_REDIRECT_URL ??
      `${value.FRONTEND_URL}/settings/connect`,
  GOOGLE_OAUTH_CALLBACK_URL:
    value.GOOGLE_OAUTH_CALLBACK_URL ??
    `http://localhost:${value.PORT}/api/auth/google/callback`,
})).superRefine((value, ctx) => {
  if (value.EMAIL_PROVIDER === "resend") {
    if (!value.RESEND_API_KEY?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "RESEND_API_KEY is required when EMAIL_PROVIDER=resend",
        path: ["RESEND_API_KEY"],
      });
    }
    if (!value.EMAIL_FROM?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'EMAIL_FROM is required when EMAIL_PROVIDER=resend (e.g. "TekziIQ <noreply@example.com>")',
        path: ["EMAIL_FROM"],
      });
    }
  }

  if (value.AI_PROVIDER === "openrouter") {
    if (!isConfiguredApiKey(value.OPENROUTER_API_KEY)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "OPENROUTER_API_KEY is required when AI_PROVIDER=openrouter",
        path: ["OPENROUTER_API_KEY"],
      });
    }
    if (!value.OPENROUTER_MODEL?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "OPENROUTER_MODEL is required when AI_PROVIDER=openrouter",
        path: ["OPENROUTER_MODEL"],
      });
    }
  }

  if (value.AI_PROVIDER === "anthropic") {
    if (!isConfiguredApiKey(value.ANTHROPIC_API_KEY)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "ANTHROPIC_API_KEY is required when AI_PROVIDER=anthropic",
        path: ["ANTHROPIC_API_KEY"],
      });
    }
  }
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(
  input: Record<string, string | undefined> = process.env,
): Env {
  const result = envSchema.safeParse(input);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${formatted}`);
  }
  return result.data;
}

let cachedEnv: Env | undefined;

export function getEnv(): Env {
  if (!cachedEnv) {
    cachedEnv = parseEnv();
  }
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = undefined;
}