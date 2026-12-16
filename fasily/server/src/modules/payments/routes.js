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

export async function paymentRoutes(app, { payments, moyasar, db, config }) {
  // Customer: start (or restart) checkout for one of their orders.
  app.post('/v1/orders/:orderId/checkout', {
    preHandler: app.requireRole('customer'),
    config: { rateLimit: { max: 20, timeWindow: '10 minutes' } },
  }, async (req, reply) => {
    const session = await payments.createIntent(req.user, req.params.orderId, req.ip);
    reply.header('Cache-Control', 'no-store');
    return session;
  });

  // Customer: the app reports the Moyasar payment id it got back (Apple Pay, STC Pay,
  // or the form's on_completed). The server re-reads it from Moyasar before trusting it.
  app.post('/v1/payments/:paymentId/confirm', { preHandler: app.requireRole('customer') }, async (req) => {
    const { moyasar_payment_id } = parse(z.object({ moyasar_payment_id: z.uuid() }), req.body);
    const own = await db.query('SELECT 1 FROM payments WHERE id = $1 AND customer_id = $2', [
      isUuid(req.params.paymentId) ? req.params.paymentId : null,
      req.user.id,
    ]);
    if (!own.rowCount) throw notFound('Payment');
    const result = await payments.reconcileById(moyasar_payment_id, { source: 'app_confirm', expectPaymentId: req.params.paymentId });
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

  // Browser returns here from 3-D Secure. Moyasar appends ?id=&status=&message=; the status
  // in the URL is ignored and the payment is read back from Moyasar.
  app.get('/v1/payments/callback', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const id = typeof req.query.id === 'string' ? req.query.id : '';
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

  // Apple Pay on the web: the payment sheet asks us to validate the merchant. We forward
  // Apple's validation URL to Moyasar (Web Registration) for our registered domain only.
  app.post('/v1/payments/applepay/validate-merchant', {
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
  }, async (req) => {
    const { validation_url } = parse(z.object({ validation_url: z.url() }), req.body);
    const u = new URL(validation_url);
    if (u.protocol !== 'https:' || !APPLE_VALIDATION_HOST.test(u.hostname)) {
      throw badRequest('invalid_validation_url', 'validation_url must be an Apple Pay gateway URL');
    }
    if (!config.APPLE_PAY_DOMAIN) throw badRequest('apple_pay_not_configured', 'Apple Pay is not configured');
    return moyasar.requestApplePaySession({
      validationUrl: validation_url,
      displayName: config.APPLE_PAY_DISPLAY_NAME,
      domainName: config.APPLE_PAY_DOMAIN,
    });
  });

  // Moyasar webhook. Authenticated by the secret_token configured on the webhook.
  app.post('/v1/webhooks/moyasar', { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } }, async (req, reply) => {
    const r = await payments.receiveWebhook(req.body);
    if (!r.accepted) return reply.code(401).send({ error: { code: 'unauthorized', message: 'Invalid webhook token' } });
    return { received: true };
  });

  // Apple Pay domain association file (from Moyasar Dashboard > Settings > Apple Pay Domains),
  // when this API is also served on the payment page's domain.
  if (config.APPLE_PAY_DOMAIN_ASSOCIATION_FILE) {
    const file = await readFile(config.APPLE_PAY_DOMAIN_ASSOCIATION_FILE);
    app.get('/.well-known/apple-developer-merchantid-domain-association', async (req, reply) =>
      reply.type('text/plain').send(file));
  }

  // ---- Admin (finance) --------------------------------------------------------------

  app.get('/v1/admin/payments', { preHandler: app.requirePermission('payments:read') }, async (req) => {
    const q = parse(z.object({
      status: z.enum(['intent_created', 'initiated', 'paid', 'failed', 'authorized', 'captured', 'refunded', 'voided', 'canceled', 'flagged']).optional(),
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
    return { payments: rows.map((p) => ({ ...presentPayment(p), moyasar_payment_id: p.moyasar_payment_id, flag_reason: p.flag_reason, customer_id: p.customer_id, live: p.live })) };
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

  // Re-read a payment from Moyasar and reconcile (support tool for stuck payments).
  app.post('/v1/admin/payments/:paymentId/sync', { preHandler: app.requirePermission('payments:read') }, async (req) => {
    if (!isUuid(req.params.paymentId)) throw notFound('Payment');
    const row = (await db.query('SELECT moyasar_payment_id FROM payments WHERE id = $1', [req.params.paymentId])).rows[0];
    if (!row) throw notFound('Payment');
    if (!row.moyasar_payment_id) throw conflict('not_charged', 'This checkout has no Moyasar payment yet');
    const r = await payments.reconcileById(row.moyasar_payment_id, { source: `admin_sync:${req.user.id}` });
    return { payment: presentPayment(r.payment), order_status: r.order.status };
  });
}
