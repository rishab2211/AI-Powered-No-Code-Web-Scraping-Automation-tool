import { z } from "zod";

// Values that have appeared in example files. They are public, so never accept them.
const PUBLIC_PLACEHOLDERS = new Set([
  "replace-with-a-random-32-plus-character-jwt-secret",
  "replace-with-internal-api-secret",
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "your_jwt_secret_key_minimum_32_characters_here",
  "your_custom_jwt_secret_key_minimum_32_characters",
  "your-super-secret-jwt-key-min-32-chars-change-in-production",
  "your_internal_api_secret_key_here",
  "your-api-secret-for-cron-jobs",
  "fallback-secret-change-in-production",
]);

const PLACEHOLDER_MESSAGE =
  "is an example value that is public; generate your own (see .env.example)";

const isPrivate = (value: string) => !PUBLIC_PLACEHOLDERS.has(value);

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  JWT_SECRET: z
    .string()
    .min(32, "JWT_SECRET must be at least 32 characters long")
    .refine(isPrivate, `JWT_SECRET ${PLACEHOLDER_MESSAGE}`),
  ENCRYPTION_SECRET_KEY: z
    .string()
    .regex(
      /^[0-9a-fA-F]{64}$/,
      "ENCRYPTION_SECRET_KEY must be a 64-character hex string (32 bytes)"
    )
    .refine(isPrivate, `ENCRYPTION_SECRET_KEY ${PLACEHOLDER_MESSAGE}`),
  API_SECRET: z
    .string()
    .min(16, "API_SECRET must be at least 16 characters long")
    .refine(isPrivate, `API_SECRET ${PLACEHOLDER_MESSAGE}`),
  GEMINI_MODEL: z.string().min(1).optional(),
  NEXT_PUBLIC_APP_URL: z.string().url().optional(),
  PUPPETEER_EXECUTABLE_PATH: z.string().optional(),
  PUPPETEER_HEADLESS: z.string().optional(),
});

export type ValidatedEnv = z.infer<typeof envSchema>;

let cachedEnv: ValidatedEnv | null = null;

export function validateEnv(): ValidatedEnv {
  if (cachedEnv) return cachedEnv;

  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment variables:\n${issues}`);
  }

  cachedEnv = parsed.data;
  return cachedEnv;
}

export function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32 || !isPrivate(secret)) {
    throw new Error(
      "JWT_SECRET environment variable is required and must be at least 32 characters"
    );
  }
  return new TextEncoder().encode(secret);
}

export function getEncryptionKey(): string {
  const key = process.env.ENCRYPTION_SECRET_KEY;
  if (!key || !/^[0-9a-fA-F]{64}$/.test(key) || !isPrivate(key)) {
    throw new Error(
      "ENCRYPTION_SECRET_KEY must be a 64-character hex string (32 bytes)"
    );
  }
  return key;
}

export function getApiSecret(): string {
  const secret = process.env.API_SECRET;
  if (!secret || secret.length < 16 || !isPrivate(secret)) {
    throw new Error(
      "API_SECRET environment variable is required and must be at least 16 characters"
    );
  }
  return secret;
}

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL || "gemini-3.8-flash";
}
