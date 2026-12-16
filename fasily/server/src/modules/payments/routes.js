import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { isUuid, presentPayment } from './service.js';

const parse = (schema, data) => {
  const r = schema.safeParse(data ?? {});
  if (!r.success) throw badRequest('validation_error', 'Invalid request', z.flattenError(r.error).fieldErrors);
  return r.data;
};

// Apple's merchant-validation hosts, e.g. apple-pay-gateway.apple.com,
// apple-pay-gateway-cert.apple.com, apple-pay-gateway-nc-pod1.apple.com.
const APPLE_VALIDATION_HOST = /^apple-pay-gateway(-[a-z0-9-]+)?\.apple\.com$/;

const checkoutBody = z.object({
  // Tap only: which hosted-page methods to show (default src_all = every enabled method).
  source: z.enum(['src_all', 'src_card', 'src_sa.mada', 'src_sa.stcpay']).optional(),
  // Tap only: Apple's PKPayment token (paymentData JSON) from a native Apple Pay sheet.
  apple_pay_token: z.object({
    data: z.string().min(1),
    header: z.object({ transactionId: z.string(), publicKeyHash: z.string(), ephemeralPublicKey: z.string() }).loose(),
    signature: z.string().min(1),
    version: z.string().optional(),
  }).loose().optional(),
  // Tap only: tok_... from the Tap Card SDK.
  card_token: z.string().max(80).optional(),
}).refine((b) => [b.source, b.apple_pay_token, b.card_token].filter(Boolean).length <= 1, 'Send only one of source, apple_pay_token, card_token');

export async function paymentRoutes(app, { payments, provider, db, config }) {
  // Customer: start (or restart) checkout for one of their orders.
  app.post('/v1/orders/:orderId/checkout', {
    preHandler: app.requireRole('customer'),
    config: { rateLimit: { max: 20, timeWindow: '10 minutes' } },
  }, async (req, reply) => {
    const options = parse(checkoutBody, req.body);
    const session = await payments.createCheckout(req.user, req.params.orderId, options, req.ip);
    reply.header('Cache-Control', 'no-store');
    return session;
  });

  // Customer: the app reports the provider payment id it got back (Tap tap_id from the
  // return URL, or Moyasar's payment id). The server re-reads it from the provider.
  app.post('/v1/payments/:paymentId/confirm', { preHandler: app.requireRole('customer') }, async (req) => {
    const { provider_payment_id } = parse(z.object({ provider_payment_id: z.string().refine(provider.isPaymentId, 'Invalid payment id') }), req.body);
    const own = await db.query('SELECT 1 FROM payments WHERE id = $1 AND customer_id = $2', [
      isUuid(req.params.paymentId) ? req.params.paymentId : null,
      req.user.id,
    ]);
    if (!own.rowCount) throw notFound('Payment');
    const result = await payments.reconcileById(provider_payment_id, { source: 'app_confirm', expectPaymentId: req.params.paymentId });
    if (!result.matched) throw notFound('Payment');
    return { payment: presentPayment(result.payment), order_status: result.order.status };
  });

  // Customer: poll the payment state of an order.
  app.get('/v1/orders/:orderId/payments', { preHandler: app.requireRole('customer') }, async (req) => {
    if (!isUuid(req.params.orderId)) throw notFound('Order');
    const { rows } = await db.query(
      `SELECT p.* FROM payments p JOIN orders o ON o.id = p.order_id
       WHERE p.order_id = $1 AND o.customer_id = $2 ORDER BY p.created_at DESC`,
      [req.params.orderId, req.user.id],
    );
    return { payments: rows.map(presentPayment) };
  });

  // The browser returns here after paying (Tap appends ?tap_id=chg_..., Moyasar ?id=&status=).
  // Any status in the URL is ignored and the payment is read back from the provider.
  app.get('/v1/payments/callback', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const raw = provider.paymentIdFromReturn(req.query);
    const id = typeof raw === 'string' ? raw : '';
    const target = new URL(config.APP_RETURN_URL);
    try {
      const result = await payments.reconcileById(id, { source: 'callback' });
      if (result.matched) {
        target.searchParams.set('order_id', result.order.id);
        target.searchParams.set('payment_id', result.payment.id);
        target.searchParams.set('status', result.payment.status);
      } else {
        target.searchParams.set('status', 'unknown');
      }
    } catch (err) {
      req.log.warn({ err: err.message }, 'payment callback could not be reconciled');
      target.searchParams.set('status', 'pending');
    }
    return reply.redirect(target.toString(), 303);
  });

  // Provider webhook (Tap: "hashstring" header; Moyasar: secret_token in the body).
  app.post(`/v1/webhooks/${provider.name}`, { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } }, async (req, reply) => {
    const r = await payments.receiveWebhook(req.headers, req.body);
    if (!r.accepted) return reply.code(401).send({ error: { code: 'unauthorized', message: 'Invalid webhook signature' } });
    return { received: true };
  });

  if (provider.name === 'moyasar') {
    // Apple Pay on the web via Moyasar: the payment sheet asks us to validate the merchant. We
    // forward Apple's validation URL to Moyasar (Web Registration) for our registered domain.
    app.post('/v1/payments/applepay/validate-merchant', {
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    }, async (req) => {
      const { validation_url } = parse(z.object({ validation_url: z.url() }), req.body);
      const u = new URL(validation_url);
      if (u.protocol !== 'https:' || !APPLE_VALIDATION_HOST.test(u.hostname)) {
        throw badRequest('invalid_validation_url', 'validation_url must be an Apple Pay gateway URL');
      }
      if (!config.APPLE_PAY_DOMAIN) throw badRequest('apple_pay_not_configured', 'Apple Pay is not configured');
      return provider.client.requestApplePaySession({
        validationUrl: validation_url,
        displayName: config.APPLE_PAY_DISPLAY_NAME,
        domainName: config.APPLE_PAY_DOMAIN,
      });
    });

    // Apple Pay domain association file (Moyasar Dashboard > Settings > Apple Pay Domains),
    // when this API is also served on the payment page's domain.
    if (config.APPLE_PAY_DOMAIN_ASSOCIATION_FILE) {
      const file = await readFile(config.APPLE_PAY_DOMAIN_ASSOCIATION_FILE);
      app.get('/.well-known/apple-developer-merchantid-domain-association', async (req, reply) =>
        reply.type('text/plain').send(file));
    }
  }

  // ---- Admin (finance) --------------------------------------------------------------

  app.get('/v1/admin/payments', { preHandler: app.requirePermission('payments:read') }, async (req) => {
    const q = parse(z.object({
      status: z.enum(['created', 'initiated', 'paid', 'failed', 'authorized', 'captured', 'refunded', 'voided', 'canceled', 'flagged']).optional(),
      order_id: z.uuid().optional(),
      limit: z.coerce.number().int().min(1).max(200).default(50),
      before: z.iso.datetime().optional(),
    }), req.query);
    const { rows } = await db.query(
      `SELECT * FROM payments
       WHERE ($1::text IS NULL OR status = $1) AND ($2::uuid IS NULL OR order_id = $2)
         AND ($3::timestamptz IS NULL OR created_at < $3)
       ORDER BY created_at DESC LIMIT $4`,
      [q.status ?? null, q.order_id ?? null, q.before ?? null, q.limit],
    );
    return { payments: rows.map((p) => ({ ...presentPayment(p), provider_payment_id: p.provider_payment_id, flag_reason: p.flag_reason, customer_id: p.customer_id, live: p.live })) };
  });

  const adminAction = z.object({
    amount: z.number().int().positive().optional(),
    reason: z.string().trim().min(3).max(500),
  });

  app.post('/v1/admin/payments/:paymentId/refund', { preHandler: app.requirePermission('payments:refund') }, async (req) => {
    const body = parse(adminAction, req.body);
    const r = await payments.refund(req.user, req.params.paymentId, body, req.ip);
    return { payment: presentPayment(r.payment), order_status: r.order.status };
  });

  app.post('/v1/admin/payments/:paymentId/void', { preHandler: app.requirePermission('payments:refund') }, async (req) => {
    const body = parse(adminAction.omit({ amount: true }), req.body);
    const r = await payments.voidPayment(req.user, req.params.paymentId, body, req.ip);
    return { payment: presentPayment(r.payment), order_status: r.order.status };
  });

  // Re-read a payment from the provider and reconcile (support tool for stuck payments).
  app.post('/v1/admin/payments/:paymentId/sync', { preHandler: app.requirePermission('payments:read') }, async (req) => {
    if (!isUuid(req.params.paymentId)) throw notFound('Payment');
    const row = (await db.query('SELECT provider_payment_id FROM payments WHERE id = $1', [req.params.paymentId])).rows[0];
    if (!row) throw notFound('Payment');
    if (!row.provider_payment_id) throw conflict('not_charged', 'This checkout has no provider payment yet');
    const r = await payments.reconcileById(row.provider_payment_id, { source: `admin_sync:${req.user.id}` });
    return { payment: presentPayment(r.payment), order_status: r.order.status };
  });
}
