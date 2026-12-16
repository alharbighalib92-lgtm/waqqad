// Loads and validates configuration from environment variables.
// Secrets (Moyasar secret key, Bodygram API key, JWT secret, webhook token) are read
// only here and never sent to clients.
import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8080),
  HOST: z.string().default('0.0.0.0'),
  // Public base URL of this API, used to build Moyasar callback URLs (https in production).
  PUBLIC_API_URL: z.url(),
  // Where the customer app lives; the payment callback redirects here with the result.
  APP_RETURN_URL: z.url(),
  CORS_ORIGINS: z.string().default(''),
  TRUST_PROXY: bool.default(false),

  DATABASE_URL: z.string().min(1),
  DATABASE_SSL: bool.default(false),

  // Tokens are issued by the FASILY auth service (phone + OTP). This API only verifies them.
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_ISSUER: z.string().default('fasily-auth'),
  JWT_AUDIENCE: z.string().default('fasily-api'),

  // Moyasar: https://docs.moyasar.com
  MOYASAR_API_URL: z.url().default('https://api.moyasar.com/v1'),
  MOYASAR_SECRET_KEY: z.string().regex(/^sk_(test|live)_/, 'MOYASAR_SECRET_KEY must start with sk_test_ or sk_live_'),
  MOYASAR_PUBLISHABLE_KEY: z.string().regex(/^pk_(test|live)_/, 'MOYASAR_PUBLISHABLE_KEY must start with pk_test_ or pk_live_'),
  // The secret_token you set on the webhook in the Moyasar dashboard.
  MOYASAR_WEBHOOK_SECRET: z.string().min(16, 'MOYASAR_WEBHOOK_SECRET must be at least 16 characters'),
  APPLE_PAY_DISPLAY_NAME: z.string().default('FASILY'),
  APPLE_PAY_LABEL: z.string().default('FASILY'),
  // Domain registered under Moyasar Dashboard > Settings > Apple Pay Domains (Web Registration).
  APPLE_PAY_DOMAIN: z.string().optional(),
  // Association file downloaded from the Moyasar dashboard; served at
  // /.well-known/apple-developer-merchantid-domain-association when set.
  APPLE_PAY_DOMAIN_ASSOCIATION_FILE: z.string().optional(),

  // Bodygram Platform: https://docs.bodygram.com/platform
  BODYGRAM_API_URL: z.url().default('https://platform.bodygram.com'),
  BODYGRAM_SCANNER_URL: z.url().default('https://www.platform.bodygram.com'),
  BODYGRAM_ORG_ID: z.string().min(1),
  BODYGRAM_API_KEY: z.string().min(1),
  // Lifetime of scan tokens handed to the phone (seconds). Bodygram's max is 31536000.
  BODYGRAM_SCAN_TOKEN_LIFETIME: z.coerce.number().int().min(60).max(31536000).default(3600),

  // Business rules (basis points: 1500 = 15%).
  CURRENCY: z.literal('SAR').default('SAR'),
  VAT_BPS: z.coerce.number().int().min(0).max(10000).default(1500),
  COMMISSION_BPS: z.coerce.number().int().min(0).max(10000).default(1200),
});

export function loadConfig(env = process.env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  const c = parsed.data;
  if (c.NODE_ENV === 'production') {
    const problems = [];
    if (!c.PUBLIC_API_URL.startsWith('https://')) problems.push('PUBLIC_API_URL must be https in production');
    if (!c.APP_RETURN_URL.startsWith('https://')) problems.push('APP_RETURN_URL must be https in production');
    if (c.MOYASAR_SECRET_KEY.startsWith('sk_test_') !== c.MOYASAR_PUBLISHABLE_KEY.startsWith('pk_test_')) {
      problems.push('Moyasar secret and publishable keys must both be test or both be live');
    }
    if (problems.length) throw new Error(`Invalid production configuration:\n  - ${problems.join('\n  - ')}`);
  }
  return {
    ...c,
    corsOrigins: c.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
    moyasarLive: c.MOYASAR_SECRET_KEY.startsWith('sk_live_'),
  };
}
