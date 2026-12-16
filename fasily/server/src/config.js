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

  // Which payment provider takes payments: Tap (default) or Moyasar.
  PAYMENT_PROVIDER: z.enum(['tap', 'moyasar']).default('tap'),

  // Tap Payments: https://developers.tap.company  (dashboard > goSell > API Credentials)
  TAP_API_URL: z.url().default('https://api.tap.company/v2'),
  TAP_SECRET_KEY: z.string().regex(/^sk_(test|live)_/, 'TAP_SECRET_KEY must start with sk_test_ or sk_live_').optional(),
  // Public key, only needed by the Tap Card SDK / Apple Pay SDK in the apps.
  TAP_PUBLIC_KEY: z.string().regex(/^pk_(test|live)_/, 'TAP_PUBLIC_KEY must start with pk_test_ or pk_live_').optional(),
  TAP_MERCHANT_ID: z.string().optional(),

  // Moyasar: https://docs.moyasar.com
  MOYASAR_API_URL: z.url().default('https://api.moyasar.com/v1'),
  MOYASAR_SECRET_KEY: z.string().regex(/^sk_(test|live)_/, 'MOYASAR_SECRET_KEY must start with sk_test_ or sk_live_').optional(),
  MOYASAR_PUBLISHABLE_KEY: z.string().regex(/^pk_(test|live)_/, 'MOYASAR_PUBLISHABLE_KEY must start with pk_test_ or pk_live_').optional(),
  // The secret_token you set on the webhook in the Moyasar dashboard.
  MOYASAR_WEBHOOK_SECRET: z.string().min(16, 'MOYASAR_WEBHOOK_SECRET must be at least 16 characters').optional(),
  APPLE_PAY_DISPLAY_NAME: z.string().default('FASILY'),
  APPLE_PAY_LABEL: z.string().default('FASILY'),
  // Moyasar only: domain registered under Moyasar Dashboard > Settings > Apple Pay Domains.
  APPLE_PAY_DOMAIN: z.string().optional(),
  // Moyasar only: association file served at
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
  const missing = (c.PAYMENT_PROVIDER === 'tap'
    ? ['TAP_SECRET_KEY']
    : ['MOYASAR_SECRET_KEY', 'MOYASAR_PUBLISHABLE_KEY', 'MOYASAR_WEBHOOK_SECRET']
  ).filter((k) => !c[k]);
  if (missing.length) {
    throw new Error(`Invalid configuration:\n${missing.map((k) => `  - ${k}: required when PAYMENT_PROVIDER=${c.PAYMENT_PROVIDER}`).join('\n')}`);
  }
  const secretKey = c.PAYMENT_PROVIDER === 'tap' ? c.TAP_SECRET_KEY : c.MOYASAR_SECRET_KEY;
  const publicKey = c.PAYMENT_PROVIDER === 'tap' ? c.TAP_PUBLIC_KEY : c.MOYASAR_PUBLISHABLE_KEY;
  const paymentLive = secretKey.startsWith('sk_live_');
  if (c.NODE_ENV === 'production') {
    const problems = [];
    if (!c.PUBLIC_API_URL.startsWith('https://')) problems.push('PUBLIC_API_URL must be https in production');
    if (!c.APP_RETURN_URL.startsWith('https://')) problems.push('APP_RETURN_URL must be https in production');
    if (publicKey && publicKey.startsWith('pk_live_') !== paymentLive) {
      problems.push('Payment secret and public keys must both be test or both be live');
    }
    if (problems.length) throw new Error(`Invalid production configuration:\n  - ${problems.join('\n  - ')}`);
  }
  return {
    ...c,
    corsOrigins: c.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
    paymentLive,
  };
}
