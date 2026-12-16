import { z } from "zod";

const schema = z.object({
  APP_ENV: z.enum(["development", "staging", "production", "test"]).default("development"),
  DATABASE_URL: z.string().min(1),
  STORAGE_DIR: z.string().default("./.storage"),
  SESSION_SECRET: z.string().min(1),
  SMS_PROVIDER: z.string().optional(),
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
