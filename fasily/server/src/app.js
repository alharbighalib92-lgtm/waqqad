import Fastify from 'fastify';
import helmet from '@fastify/helmet';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import jwt from '@fastify/jwt';
import { AppError, UpstreamError } from './lib/errors.js';
import { registerAuth } from './lib/auth.js';
import { createTapProvider } from './integrations/providers/tap.js';
import { createMoyasarProvider } from './integrations/providers/moyasar.js';
import { createBodygramClient } from './integrations/bodygram.js';
import { createPaymentService } from './modules/payments/service.js';
import { paymentRoutes } from './modules/payments/routes.js';
import { orderRoutes } from './modules/orders/routes.js';
import { measurementRoutes } from './modules/measurements/routes.js';
import { createFieldCrypto, sha256 } from './lib/secure.js';
import { createStorage } from './services/storage.js';
import { createSmsSender } from './services/sms.js';
import { createMailer } from './services/mailer.js';
import { createPush } from './services/push.js';
import { createNotifier } from './services/notify.js';
import { createVerificationService } from './modules/verification/service.js';
import { createOrderWorkflow } from './modules/orders/workflow.js';
import { authRoutes } from './modules/auth/routes.js';
import { documentRoutes } from './modules/documents/routes.js';
import { catalogRoutes } from './modules/catalog/routes.js';
import { partnerRoutes } from './modules/partner/routes.js';
import { mufassalRoutes, homeRequestRoutes, manualMeasurementRoutes } from './modules/mufassal/routes.js';
import { deviceRoutes } from './modules/devices/routes.js';
import { supportRoutes } from './modules/support/routes.js';
import { adminRoutes } from './modules/admin/routes.js';

// Builds the API. Dependencies can be injected (tests pass a fetch stub for the providers
// and capture SMS/email).
export async function buildApp({ config, db, fetchImpl = fetch, logger = true, overrides = {} }) {
  const app = Fastify({
    logger: logger && {
      level: config.NODE_ENV === 'production' ? 'info' : 'debug',
      // Never write credentials, tokens or photos to logs.
      redact: ['req.headers.authorization', 'req.headers.cookie', 'body.secret_token', 'body.apple_pay_token', 'body.front_photo', 'body.right_photo',
        'body.code', 'body.refresh_token', 'body.registration_token', 'body.national_id', 'body.iban', 'body.file', 'body.token'],
    },
    trustProxy: config.TRUST_PROXY,
    bodyLimit: 1024 * 1024,
  });

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, {
    origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes(origin)),
    credentials: false,
  });
  await app.register(jwt, {
    secret: config.JWT_SECRET,
    sign: { iss: config.JWT_ISSUER, aud: config.JWT_AUDIENCE, algorithm: 'HS256' },
    verify: { allowedIss: config.JWT_ISSUER, allowedAud: config.JWT_AUDIENCE, algorithms: ['HS256'] },
  });
  // Signed-in requests are limited per account (a verified token, so the key cannot be
  // forged), SUNMI devices per device, anonymous requests per IP.
  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: '1 minute',
    keyGenerator: (req) => {
      const h = req.headers.authorization ?? '';
      if (h.startsWith('Bearer ')) {
        try { return `user:${app.jwt.verify(h.slice(7)).sub}`; } catch { /* fall through to IP */ }
      }
      if (h.startsWith('Device ')) return `device:${sha256(h.slice(7)).slice(0, 32)}`;
      return `ip:${req.ip}`;
    },
  });
  registerAuth(app, { db });

  const provider = config.PAYMENT_PROVIDER === 'tap'
    ? createTapProvider({ config, fetchImpl })
    : createMoyasarProvider({ config, fetchImpl });
  const bodygram = createBodygramClient({
    apiUrl: config.BODYGRAM_API_URL,
    scannerUrl: config.BODYGRAM_SCANNER_URL,
    orgId: config.BODYGRAM_ORG_ID,
    apiKey: config.BODYGRAM_API_KEY,
    fetchImpl,
  });
  const crypto = createFieldCrypto(config.DATA_ENCRYPTION_KEY);
  const storage = createStorage({ config, crypto });
  const sms = overrides.sms ?? createSmsSender({ config, log: app.log });
  const mailer = overrides.mailer ?? createMailer({ config });
  const push = createPush({ config, db, log: app.log, fetchImpl });
  const notifier = createNotifier({ db, push, log: app.log });
  const verification = createVerificationService({ db, config, notifier });

  const payments = createPaymentService({
    db, provider, config, log: app.log,
    hooks: {
      async orderPaid(order) {
        const store = (await db.query('SELECT owner_user_id FROM stores WHERE id = $1', [order.store_id])).rows[0];
        notifier.notify(order.customer_id, 'order_paid', { number: order.number }, { order_id: order.id });
        if (store) notifier.notify(store.owner_user_id, 'store_new_order', { number: order.number }, { order_id: order.id });
      },
      async orderReversed(order, status) {
        if (status === 'refunded') notifier.notify(order.customer_id, 'order_refunded', { number: order.number }, { order_id: order.id });
      },
      async paymentFailed(order) {
        notifier.notifyStaff('payments:read', 'admin_payment_failed', { number: order.number }, { order_id: order.id });
      },
      async refundFailed(payment, message) {
        notifier.notifyStaff('payments:refund', 'admin_refund_failed', { payment: payment.id, reason: message ?? '' }, { payment_id: payment.id });
      },
    },
  });
  const workflow = createOrderWorkflow({ db, payments, notifier, log: app.log });
  app.decorate('payments', payments);
  app.decorate('notifier', notifier);
  app.decorate('verification', verification);
  // Waits for background work (webhook processing, notifications). Used by tests and shutdown.
  app.decorate('drain', async () => {
    for (let i = 0; i < 5; i++) {
      await payments.drain();
      await notifier.drain();
      await new Promise((r) => setImmediate(r));
    }
  });
  const ctx = { db, config, crypto, storage, sms, mailer, notifier, verification, workflow, payments };

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (err instanceof UpstreamError) {
      req.log.error({ provider: err.provider, status: err.status, body: err.body }, err.message);
      const status = err.status === 429 ? 503 : 502;
      return reply.code(status).send({ error: { code: 'provider_error', message: `${err.provider} is not available right now, please try again` } });
    }
    if (err.statusCode === 429) {
      return reply.code(429).send({ error: { code: 'rate_limited', message: err.message } });
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply.code(err.statusCode).send({ error: { code: err.code || 'bad_request', message: err.message } });
    }
    req.log.error(err);
    return reply.code(500).send({ error: { code: 'internal_error', message: 'Something went wrong' } });
  });

  app.get('/health', async () => {
    await db.query('SELECT 1');
    return { ok: true };
  });

  await app.register(async (scope) => authRoutes(scope, ctx));
  await app.register(async (scope) => catalogRoutes(scope, ctx));
  await app.register(async (scope) => documentRoutes(scope, ctx));
  await app.register(async (scope) => partnerRoutes(scope, ctx));
  await app.register(async (scope) => mufassalRoutes(scope, ctx));
  await app.register(async (scope) => homeRequestRoutes(scope, ctx));
  await app.register(async (scope) => manualMeasurementRoutes(scope, ctx));
  await app.register(async (scope) => deviceRoutes(scope, ctx));
  await app.register(async (scope) => supportRoutes(scope, ctx));
  await app.register(async (scope) => adminRoutes(scope, ctx));
  await app.register(async (scope) => orderRoutes(scope, { db, config }));
  await app.register(async (scope) => paymentRoutes(scope, { payments, provider, db, config }));
  await app.register(async (scope) => measurementRoutes(scope, { db, bodygram, config }));

  app.addHook('onClose', async () => {
    await app.drain();
  });
  return app;
}
