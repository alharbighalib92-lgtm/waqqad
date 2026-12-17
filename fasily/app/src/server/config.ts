import { z } from "zod";

const schema = z.object({
  // No default: a deploy that forgets APP_ENV must fail to start, never fall back to development behaviour
  // (which shows SMS codes on screen).
  APP_ENV: z.enum(["development", "staging", "production", "test"]),
  DATABASE_URL: z.string().min(1),
  STORAGE_DIR: z.string().default("./.storage"),
  SESSION_SECRET: z.string().min(1),
  SMS_PROVIDER: z.string().optional(),
  /** Comma-separated web origins allowed to call /api/v1 from a browser (app web previews). Native apps send none. */
  APP_ORIGINS: z.string().optional(),
});

export type AppEnv = z.infer<typeof schema>["APP_ENV"];

function load() {
  const env = schema.parse(process.env);
  return {
    appEnv: env.APP_ENV,
    databaseUrl: env.DATABASE_URL,
    storageDir: env.STORAGE_DIR,
    sessionSecret: env.SESSION_SECRET,
    smsProvider: env.SMS_PROVIDER || null,
    appOrigins: (env.APP_ORIGINS ?? "").split(",").map((x) => x.trim()).filter(Boolean),
  };
}

let cached: ReturnType<typeof load> | null = null;
export function config() {
  if (!cached) cached = load();
  return cached;
}
export function resetConfigForTests() {
  cached = null;
}
