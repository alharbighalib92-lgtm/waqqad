// Payment flow with Moyasar Payment Intents.
//
//  1. Customer starts checkout -> createIntent(): the server prices the order from the
//     database and creates a Moyasar payment intent with the amount, currency, callback URL
//     and metadata (order_id, payment_id) locked. Only the intent id and its single-use
//     client_secret go back to the device.
//  2. The device fulfils the intent directly with Moyasar using the publishable key:
//     mada / Visa / Mastercard (3-D Secure), Apple Pay, or STC Pay (OTP).
//  3. The result is never taken from the device. reconcile() always fetches the payment
//     from Moyasar with the secret key and checks it against our records before an order
//     is marked paid. It runs from the 3DS callback, from the app's confirm call and from
//     the Moyasar webhook; whichever arrives first wins, the others are no-ops.
import { timingSafeEqual, createHash } from 'node:crypto';
import { withTransaction } from '../../db/pool.js';
import { audit } from '../../lib/audit.js';
import { saleSplit, refundSplit } from '../../lib/money.js';
import { notFound, conflict, badRequest, forbidden } from '../../lib/errors.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Moyasar payment statuses that we mirror locally.
const MOYASAR_STATUSES = new Set(['initiated', 'paid', 'failed', 'authorized', 'captured', 'refunded', 'voided']);
// Higher rank = later in the lifecycle; a stale read can never move a payment backwards.
const RANK = { intent_created: 0, canceled: 0, initiated: 1, failed: 2, authorized: 2, paid: 3, captured: 3, refunded: 4, voided: 4, flagged: 5 };
const CHARGED = new Set(['paid', 'captured']);

export const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);

export function safeEqual(a, b) {
  const ha = createHash('sha256').update(String(a ?? '')).digest();
  const hb = createHash('sha256').update(String(b ?? '')).digest();
  return timingSafeEqual(ha, hb) && String(a ?? '').length > 0;
}

// Public view of a payment row for API responses (no provider internals).
export function presentPayment(p) {
  return {
    id: p.id,
    order_id: p.order_id,
    status: p.status,
    amount_halalas: p.amount_halalas,
    refunded_halalas: p.refunded_halalas,
    currency: p.currency,
    method: p.method,
    card_company: p.card_company,
    last4: p.last4,
    failure_message: p.failure_message,
    paid_at: p.paid_at,
    created_at: p.created_at,
  };
}

export function createPaymentService({ db, moyasar, config, log }) {
  const callbackUrl = `${config.PUBLIC_API_URL.replace(/\/$/, '')}/v1/payments/callback`;
  const inflight = new Set();

  // ---- 1. Checkout -------------------------------------------------------------------

  async function createIntent(user, orderId, ip) {
    if (!isUuid(orderId)) throw notFound('Order');
    const { payment, order, staleIntents } = await withTransaction(db, async (c) => {
      const { rows } = await c.query(
        `SELECT o.*, s.status AS store_status FROM orders o JOIN stores s ON s.id = o.store_id
         WHERE o.id = $1 AND o.customer_id = $2 FOR UPDATE OF o`,
        [orderId, user.id],
      );
      const o = rows[0];
      if (!o) throw notFound('Order');
      if (o.status !== 'pending_payment') throw conflict('order_not_payable', 'This order is not awaiting payment');
      if (o.store_status !== 'approved') throw conflict('store_unavailable', 'This store is not accepting orders right now');
      const charged = await c.query(
        `SELECT 1 FROM payments WHERE order_id = $1 AND status IN ('paid','captured','authorized')`,
        [o.id],
      );
      // An abandoned 3-D Secure attempt ('initiated') does not block a new attempt; if both
      // end up charged, reconcile() refunds the second one automatically.
      if (charged.rowCount) throw conflict('already_paid', 'This order has already been paid');
      const stale = await c.query(
        `UPDATE payments SET status = 'canceled', updated_at = now()
         WHERE order_id = $1 AND status = 'intent_created' RETURNING intent_id`,
        [o.id],
      );
      const ins = await c.query(
        `INSERT INTO payments (order_id, customer_id, amount_halalas, currency, live)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [o.id, user.id, o.total_halalas, o.currency, config.moyasarLive],
      );
      return { payment: ins.rows[0], order: o, staleIntents: stale.rows.map((r) => r.intent_id).filter(Boolean) };
    });

    // Previous checkout attempts for this order can no longer be used.
    for (const intentId of staleIntents) {
      moyasar.cancelPaymentIntent(intentId).catch((err) => log.warn({ err: err.message, intentId }, 'could not cancel stale intent'));
    }

    let intent;
    try {
      intent = await moyasar.createPaymentIntent({
        amount: order.total_halalas,
        currency: order.currency,
        description: `FASILY order #${order.number}`,
        callbackUrl,
        metadata: { order_id: order.id, payment_id: payment.id, order_number: String(order.number) },
      });
    } catch (err) {
      await db.query(`UPDATE payments SET status = 'canceled', failure_message = $2, updated_at = now() WHERE id = $1`, [
        payment.id,
        'Could not start payment with Moyasar',
      ]);
      throw err;
    }

    await db.query(`UPDATE payments SET intent_id = $2, intent_expires_at = $3, updated_at = now() WHERE id = $1`, [
      payment.id,
      intent.id,
      intent.expires_at,
    ]);
    await audit(db, { actor: user, action: 'payment.intent_created', entityType: 'payment', entityId: payment.id, details: { order_id: order.id, amount: order.total_halalas, intent_id: intent.id }, ip });

    return {
      payment_id: payment.id,
      order_id: order.id,
      order_number: order.number,
      amount: order.total_halalas,
      currency: order.currency,
      description: intent.description,
      callback_url: callbackUrl,
      expires_at: intent.expires_at,
      intent: { id: intent.id, client_secret: intent.client_secret },
      publishable_api_key: config.MOYASAR_PUBLISHABLE_KEY,
      methods: config.APPLE_PAY_DOMAIN ? ['creditcard', 'applepay', 'stcpay'] : ['creditcard', 'stcpay'],
      supported_networks: ['mada', 'visa', 'mastercard'],
      apple_pay: {
        country: 'SA',
        label: config.APPLE_PAY_LABEL,
        validate_merchant_url: `${config.PUBLIC_API_URL.replace(/\/$/, '')}/v1/payments/applepay/validate-merchant`,
      },
    };
  }

  // ---- 2. Reconciliation (the only place an order becomes paid) ---------------------

  async function reconcileById(moyasarPaymentId, { source, expectPaymentId } = {}) {
    if (!isUuid(moyasarPaymentId)) throw badRequest('invalid_payment_id', 'Invalid payment id');
    const mp = await moyasar.fetchPayment(moyasarPaymentId);
    if (expectPaymentId && mp?.metadata?.payment_id !== expectPaymentId) {
      throw forbidden('This payment does not belong to this checkout');
    }
    return reconcile(mp, { source });
  }

  async function reconcile(mp, { source = 'unknown' } = {}) {
    const meta = mp?.metadata || {};
    const followUps = [];
    const result = await withTransaction(db, async (c) => {
      let row = (await c.query('SELECT * FROM payments WHERE moyasar_payment_id = $1 FOR UPDATE', [mp.id])).rows[0];
      if (!row && isUuid(meta.payment_id)) {
        row = (await c.query('SELECT * FROM payments WHERE id = $1 FOR UPDATE', [meta.payment_id])).rows[0];
      }
      if (!row) {
        log.warn({ moyasar_payment_id: mp.id, source }, 'Moyasar payment does not match any FASILY payment');
        return { matched: false };
      }
      const order = (await c.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [row.order_id])).rows[0];

      // Cross-check everything the device could have influenced.
      const problems = [];
      if (meta.order_id !== row.order_id) problems.push('order_id metadata mismatch');
      if (meta.payment_id && meta.payment_id !== row.id) problems.push('payment_id metadata mismatch');
      if (mp.amount !== row.amount_halalas) problems.push(`amount ${mp.amount} != expected ${row.amount_halalas}`);
      if (mp.currency !== row.currency) problems.push(`currency ${mp.currency} != ${row.currency}`);
      if (row.moyasar_payment_id && row.moyasar_payment_id !== mp.id) problems.push('a different Moyasar payment already claimed this checkout');
      if (problems.length) {
        // Keep the Moyasar id (unless another payment claimed this row) so finance can refund it.
        await c.query(
          `UPDATE payments SET status = 'flagged', flag_reason = $2, moyasar_payment_id = COALESCE(moyasar_payment_id, $3),
             refunded_halalas = CASE WHEN moyasar_payment_id IS NULL OR moyasar_payment_id = $3 THEN $4 ELSE refunded_halalas END,
             updated_at = now()
           WHERE id = $1`,
          [row.id, problems.join('; '), mp.id, Number.isInteger(mp.refunded) ? mp.refunded : 0],
        );
        await audit(c, { action: 'payment.flagged', entityType: 'payment', entityId: row.id, details: { problems, moyasar_payment_id: mp.id, source } });
        log.error({ payment_id: row.id, problems }, 'payment flagged for review');
        return { matched: true, flagged: true, payment: { ...row, status: 'flagged' }, order };
      }

      if (!MOYASAR_STATUSES.has(mp.status)) return { matched: true, payment: row, order };
      const prev = row.status;
      const next = RANK[mp.status] >= RANK[prev] ? mp.status : prev;
      const src = mp.source || {};
      const last4 = typeof src.number === 'string' ? src.number.replace(/\D/g, '').slice(-4) || null : null;
      const refunded = Number.isInteger(mp.refunded) ? mp.refunded : row.refunded_halalas;
      const { rows: updated } = await c.query(
        `UPDATE payments SET
           moyasar_payment_id = $2, status = $3, method = COALESCE($4, method),
           card_company = COALESCE($5, card_company), last4 = COALESCE($6, last4),
           failure_message = $7, refunded_halalas = $8,
           paid_at = CASE WHEN $3 IN ('paid','captured') AND paid_at IS NULL THEN now() ELSE paid_at END,
           updated_at = now()
         WHERE id = $1 RETURNING *`,
        [row.id, mp.id, next, src.type ?? null, src.company ?? null, last4, next === 'failed' ? src.message ?? 'Payment failed' : null, refunded],
      );
      const payment = updated[0];

      // First time money is captured for this checkout.
      if (CHARGED.has(next) && !CHARGED.has(prev) && prev !== 'refunded' && prev !== 'voided') {
        if (order.status === 'pending_payment') {
          await c.query(`UPDATE orders SET status = 'new', paid_at = now(), updated_at = now() WHERE id = $1`, [order.id]);
          order.status = 'new';
          const split = saleSplit({ subtotal: order.subtotal_halalas, vat: order.vat_halalas }, config.COMMISSION_BPS);
          for (const [account, amount] of Object.entries(split)) {
            await c.query(
              `INSERT INTO ledger_entries (order_id, payment_id, store_id, account, entry_type, amount_halalas)
               VALUES ($1, $2, $3, $4, 'sale', $5)`,
              [order.id, payment.id, order.store_id, account, amount],
            );
          }
          await audit(c, { action: 'payment.paid', entityType: 'payment', entityId: payment.id, details: { order_id: order.id, amount: mp.amount, method: src.type, source } });
        } else {
          // The order was already paid (or cancelled) - this is a second charge. Refund it.
          await c.query(`UPDATE payments SET flag_reason = 'duplicate charge, refunding automatically' WHERE id = $1`, [payment.id]);
          await audit(c, { action: 'payment.duplicate', entityType: 'payment', entityId: payment.id, details: { order_id: order.id, order_status: order.status } });
          followUps.push(() => refundDuplicate(payment.id, mp.id));
        }
      }

      // Money returned: reverse the ledger proportionally for the newly refunded amount.
      const sale = await c.query(
        `SELECT account, SUM(amount_halalas)::int AS amount FROM ledger_entries
         WHERE payment_id = $1 AND entry_type = 'sale' GROUP BY account`,
        [payment.id],
      );
      if (sale.rowCount) {
        const reversedTotal = -(await c.query(
          `SELECT COALESCE(SUM(amount_halalas), 0)::int AS s FROM ledger_entries WHERE payment_id = $1 AND entry_type = 'refund'`,
          [payment.id],
        )).rows[0].s;
        const target = next === 'voided' ? payment.amount_halalas : payment.refunded_halalas;
        const delta = target - reversedTotal;
        if (delta > 0) {
          const split = Object.fromEntries(['platform_commission', 'store_payable', 'vat_payable'].map((a) => [a, sale.rows.find((r) => r.account === a)?.amount ?? 0]));
          const reversal = refundSplit(split, payment.amount_halalas, delta);
          for (const [account, amount] of Object.entries(reversal)) {
            if (amount === 0) continue;
            await c.query(
              `INSERT INTO ledger_entries (order_id, payment_id, store_id, account, entry_type, amount_halalas)
               VALUES ($1, $2, $3, $4, 'refund', $5)`,
              [order.id, payment.id, order.store_id, account, amount],
            );
          }
          if (target === payment.amount_halalas) {
            const newStatus = next === 'voided' ? 'cancelled' : 'refunded';
            await c.query(`UPDATE orders SET status = $2, updated_at = now() WHERE id = $1`, [order.id, newStatus]);
            order.status = newStatus;
          }
          await audit(c, { action: `payment.${next === 'voided' ? 'voided' : 'refunded'}`, entityType: 'payment', entityId: payment.id, details: { order_id: order.id, amount: delta, source } });
        }
      }

      if (next === 'failed' && prev !== 'failed') {
        await audit(c, { action: 'payment.failed', entityType: 'payment', entityId: payment.id, details: { order_id: order.id, message: payment.failure_message, source } });
      }
      return { matched: true, payment, order };
    });

    for (const run of followUps) await run().catch((err) => log.error({ err: err.message }, 'follow-up failed'));
    return result;
  }

  async function refundDuplicate(paymentId, moyasarPaymentId) {
    const mp = await moyasar.refundPayment(moyasarPaymentId);
    await db.query(
      `UPDATE payments SET status = $2, refunded_halalas = $3, updated_at = now() WHERE id = $1`,
      [paymentId, mp.status === 'refunded' ? 'refunded' : 'flagged', mp.refunded ?? 0],
    );
    await audit(db, { action: 'payment.duplicate_refunded', entityType: 'payment', entityId: paymentId, details: { status: mp.status } });
  }

  // ---- 3. Webhooks --------------------------------------------------------------------

  // Stores the event and acknowledges quickly; processing happens right after, and any
  // event that failed to process is retried by processPending().
  async function receiveWebhook(body) {
    if (!body || typeof body !== 'object' || !safeEqual(body.secret_token, config.MOYASAR_WEBHOOK_SECRET)) {
      return { accepted: false };
    }
    if (typeof body.id !== 'string' || typeof body.type !== 'string') return { accepted: true, ignored: true };
    const { secret_token: _drop, ...payload } = body;
    const ins = await db.query(
      `INSERT INTO payment_events (id, type, live, moyasar_payment_id, payload)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING RETURNING id`,
      [body.id, body.type, typeof body.live === 'boolean' ? body.live : null, body.type.startsWith('payment_') ? body.data?.id ?? null : null, payload],
    );
    if (ins.rowCount) track(processEvent(body.id));
    return { accepted: true, duplicate: ins.rowCount === 0 };
  }

  async function processEvent(eventId) {
    const ev = (await db.query('SELECT * FROM payment_events WHERE id = $1', [eventId])).rows[0];
    if (!ev || ev.processed_at) return;
    try {
      if (ev.type === 'webhook_verification') {
        // Moyasar asks us to echo a one-time code to prove we own the URL.
        const { webhook_id: webhookId, verification_code: code } = ev.payload.data || {};
        if (webhookId && code) await moyasar.verifyWebhook(webhookId, code);
        await audit(db, { action: 'webhook.verified', entityType: 'webhook', entityId: webhookId });
      } else if (ev.type.startsWith('payment_') && ev.moyasar_payment_id) {
        if (ev.live !== null && ev.live !== config.moyasarLive) throw new Error('live/test mode mismatch');
        // Do not trust the webhook body for amounts or status: read the payment back.
        await reconcileById(ev.moyasar_payment_id, { source: `webhook:${ev.type}` });
      }
      await db.query('UPDATE payment_events SET processed_at = now(), error = NULL WHERE id = $1', [eventId]);
    } catch (err) {
      log.error({ err: err.message, eventId }, 'webhook processing failed');
      await db.query('UPDATE payment_events SET error = $2 WHERE id = $1', [eventId, String(err.message).slice(0, 500)]);
    }
  }

  async function processPending() {
    const { rows } = await db.query(
      `SELECT id FROM payment_events WHERE processed_at IS NULL AND received_at < now() - interval '30 seconds'
       AND received_at > now() - interval '3 days' ORDER BY received_at LIMIT 50`,
    );
    for (const r of rows) await processEvent(r.id);
    return rows.length;
  }

  function track(promise) {
    inflight.add(promise);
    promise.finally(() => inflight.delete(promise));
  }

  // ---- 4. Admin operations ------------------------------------------------------------

  async function loadForAdmin(paymentId) {
    if (!isUuid(paymentId)) throw notFound('Payment');
    const row = (await db.query('SELECT * FROM payments WHERE id = $1', [paymentId])).rows[0];
    if (!row) throw notFound('Payment');
    if (!row.moyasar_payment_id) throw conflict('not_charged', 'This payment was never charged');
    return row;
  }

  async function refund(actor, paymentId, { amount, reason }, ip) {
    const row = await loadForAdmin(paymentId);
    // Flagged payments (e.g. charged a wrong amount) can be refunded so the customer is never stuck.
    if (!CHARGED.has(row.status) && !['refunded', 'flagged'].includes(row.status)) {
      throw conflict('not_refundable', `A ${row.status} payment cannot be refunded`);
    }
    const remaining = row.amount_halalas - row.refunded_halalas;
    if (remaining <= 0) throw conflict('fully_refunded', 'This payment is already fully refunded');
    if (amount !== undefined && amount > remaining) throw badRequest('amount_too_large', `At most ${remaining} halalas can be refunded`);
    await audit(db, { actor, action: 'payment.refund_requested', entityType: 'payment', entityId: row.id, details: { amount: amount ?? remaining, reason }, ip });
    const mp = await moyasar.refundPayment(row.moyasar_payment_id, amount);
    return reconcile(mp, { source: `admin_refund:${actor.id}` });
  }

  async function voidPayment(actor, paymentId, { reason }, ip) {
    const row = await loadForAdmin(paymentId);
    if (!['paid', 'captured', 'authorized'].includes(row.status)) throw conflict('not_voidable', `A ${row.status} payment cannot be voided`);
    await audit(db, { actor, action: 'payment.void_requested', entityType: 'payment', entityId: row.id, details: { reason }, ip });
    const mp = await moyasar.voidPayment(row.moyasar_payment_id);
    return reconcile(mp, { source: `admin_void:${actor.id}` });
  }

  return {
    createIntent,
    reconcile,
    reconcileById,
    receiveWebhook,
    processEvent,
    processPending,
    refund,
    voidPayment,
    // Resolves when background webhook processing has finished (used by tests and shutdown).
    drain: () => Promise.allSettled([...inflight]),
  };
}
