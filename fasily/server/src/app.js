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

// Builds the API. Dependencies can be injected (tests pass a fetch stub for the providers).
export async function buildApp({ config, db, fetchImpl = fetch, logger = true }) {
  const app = Fastify({
    logger: logger && {
      level: config.NODE_ENV === 'production' ? 'info' : 'debug',
      // Never write credentials, tokens or photos to logs.
      redact: ['req.headers.authorization', 'req.headers.cookie', 'body.secret_token', 'body.apple_pay_token', 'body.front_photo', 'body.right_photo'],
    },
    trustProxy: config.TRUST_PROXY,
    bodyLimit: 1024 * 1024,
  });

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, {
    origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes(origin)),
    credentials: false,
  });
  await app.register(rateLimit, { global: true, max: 300, timeWindow: '1 minute' });
  await app.register(jwt, {
    secret: config.JWT_SECRET,
    verify: { allowedIss: config.JWT_ISSUER, allowedAud: config.JWT_AUDIENCE, algorithms: ['HS256'] },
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
  const payments = createPaymentService({ db, provider, config, log: app.log });
  app.decorate('payments', payments);

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (err instanceof UpstreamError) {
      req.log.error({ provider: err.provider, status: err.status, body: err.body }, err.message);
      const status = err.status === 429 ? 503 : 502;
      return reply.code(status).send({ error: { code: 'provider_error', message: `${err.provider} is not available right now, please try again` } });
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

  await app.register(async (scope) => orderRoutes(scope, { db, config }));
  await app.register(async (scope) => paymentRoutes(scope, { payments, provider, db, config }));
  await app.register(async (scope) => measurementRoutes(scope, { db, bodygram, config }));

  app.addHook('onClose', async () => {
    await payments.drain();
  });
  return app;
}
