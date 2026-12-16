// Payment flow, independent of the provider (Tap by default, Moyasar optional).
//
//  1. createCheckout(): the server prices the order from the database and asks the provider
//     for a checkout with that amount and metadata (order_id, payment_id) fixed:
//       - Tap: a charge; the customer pays on Tap's hosted page (mada, Visa, Mastercard,
//         Apple Pay, STC Pay), or the server charges a native Apple Pay / Card SDK token.
//       - Moyasar: a payment intent the device fulfils with the publishable key.
//     Card numbers never reach this server.
//  2. reconcile() is the only place an order becomes paid. It always works from the payment
//     as read from the provider with the secret key (never from the device, a redirect URL
//     or an unverified webhook) and checks order id, payment id, amount and currency.
//     It runs from the return URL, the app's confirm call and the webhook; the first one
//     wins and the others change nothing.
import { withTransaction, afterCommit } from '../../db/pool.js';
import { audit } from '../../lib/audit.js';
import { saleSplit, refundSplit } from '../../lib/money.js';
import { notFound, conflict, badRequest, forbidden } from '../../lib/errors.js';

export { safeEqual } from '../../lib/crypto.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Higher rank = later in the lifecycle; a stale read can never move a payment backwards.
// A flagged payment may have been charged a different amount than the order total.
const refundableOf = (row) => (row.charged_halalas ?? row.amount_halalas) - row.refunded_halalas;

const RANK = { created: 0, canceled: 0, initiated: 1, failed: 2, authorized: 2, paid: 3, captured: 3, refunded: 4, voided: 4, flagged: 5 };
const CHARGED = new Set(['paid', 'captured']);

export const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);

// Public view of a payment row for API responses (no provider internals).
export function presentPayment(p) {
  return {
    id: p.id,
    order_id: p.order_id,
    provider: p.provider,
    status: p.status,
    amount_halalas: p.amount_halalas,
    refunded_halalas: p.refunded_halalas,
    charged_halalas: p.charged_halalas,
    currency: p.currency,
    method: p.method,
    card_company: p.card_company,
    last4: p.last4,
    failure_message: p.failure_message,
    paid_at: p.paid_at,
    created_at: p.created_at,
  };
}

// hooks (all optional, run after commit): orderPaid(order), orderReversed(order, status),
// paymentFailed(order, payment), refundFailed(payment, message).
export function createPaymentService({ db, provider, config, log, hooks = {} }) {
  const hook = (c, name, ...args) => hooks[name] && afterCommit(c, () => hooks[name](...args));
  const api = config.PUBLIC_API_URL.replace(/\/$/, '');
  const urls = { callback: `${api}/v1/payments/callback`, webhook: `${api}/v1/webhooks/${provider.name}` };
  const inflight = new Set();

  // ---- 1. Checkout -------------------------------------------------------------------

  async function createCheckout(user, orderId, options, ip) {
    if (!isUuid(orderId)) throw notFound('Order');
    const { payment, order, customer, stale } = await withTransaction(db, async (c) => {
      const { rows } = await c.query(
        `SELECT o.*, s.status AS store_status FROM orders o JOIN stores s ON s.id = o.store_id
         WHERE o.id = $1 AND o.customer_id = $2 FOR UPDATE OF o`,
        [orderId, user.id],
      );
      const o = rows[0];
      if (!o) throw notFound('Order');
      if (o.status !== 'pending_payment') throw conflict('order_not_payable', 'This order is not awaiting payment');
      if (o.store_status !== 'approved') throw conflict('store_unavailable', 'This store is not accepting orders right now');
      // An abandoned attempt ('initiated') does not block a new one; if both end up charged,
      // reconcile() refunds the second one automatically.
      const charged = await c.query(`SELECT 1 FROM payments WHERE order_id = $1 AND status IN ('paid','captured','authorized')`, [o.id]);
      if (charged.rowCount) throw conflict('already_paid', 'This order has already been paid');
      const old = await c.query(
        `UPDATE payments SET status = 'canceled', updated_at = now()
         WHERE order_id = $1 AND status = 'created' RETURNING checkout_ref`,
        [o.id],
      );
      const ins = await c.query(
        `INSERT INTO payments (order_id, customer_id, provider, amount_halalas, currency, live)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [o.id, user.id, provider.name, o.total_halalas, o.currency, config.paymentLive],
      );
      const cust = (await c.query('SELECT full_name, phone, email FROM users WHERE id = $1', [user.id])).rows[0];
      return { payment: ins.rows[0], order: o, customer: cust, stale: old.rows.map((r) => r.checkout_ref).filter(Boolean) };
    });

    for (const ref of stale) {
      provider.cancelCheckout(ref).catch((err) => log.warn({ err: err.message, ref }, 'could not cancel stale checkout'));
    }

    let started;
    try {
      started = await provider.startCheckout({ order, payment, customer, urls, options });
    } catch (err) {
      await db.query(`UPDATE payments SET status = 'canceled', failure_message = $2, updated_at = now() WHERE id = $1`, [
        payment.id,
        'Could not start payment',
      ]);
      throw err;
    }
    await db.query(
      `UPDATE payments SET checkout_ref = $2, checkout_expires_at = $3, provider_payment_id = COALESCE($4, provider_payment_id), updated_at = now()
       WHERE id = $1`,
      [payment.id, started.checkoutRef, started.expiresAt, started.providerPaymentId],
    );
    await audit(db, { actor: user, action: 'payment.checkout_created', entityType: 'payment', entityId: payment.id, details: { provider: provider.name, order_id: order.id, amount: order.total_halalas, ref: started.checkoutRef }, ip });

    // Tap answers with the charge itself (initiated, or already captured for token payments).
    // It came straight from the provider to us, so it can be reconciled as is.
    let status = 'created';
    let failureMessage = null;
    if (started.result) {
      const r = await reconcile(started.result, { source: 'checkout' });
      status = r.payment?.status ?? status;
      failureMessage = r.payment?.failure_message ?? null;
    }

    return {
      provider: provider.name,
      payment_id: payment.id,
      order_id: order.id,
      order_number: order.number,
      amount: order.total_halalas,
      currency: order.currency,
      status,
      failure_message: failureMessage,
      ...started.client,
    };
  }

  // ---- 2. Reconciliation (the only place an order becomes paid) ---------------------

  async function reconcileById(providerPaymentId, { source, expectPaymentId } = {}) {
    if (!provider.isPaymentId(providerPaymentId)) throw badRequest('invalid_payment_id', 'Invalid payment id');
    const p = await provider.fetchPayment(providerPaymentId);
    if (expectPaymentId && p.metadata.payment_id !== expectPaymentId) {
      throw forbidden('This payment does not belong to this checkout');
    }
    return reconcile(p, { source });
  }

  // Reverses the ledger for money returned since the last reversal and closes the order
  // when everything has been returned. `target` is the total refunded (or voided) amount.
  async function applyReversal(c, payment, order, target, { voided = false, source } = {}) {
    const sale = await c.query(
      `SELECT account, SUM(amount_halalas)::int AS amount FROM ledger_entries
       WHERE payment_id = $1 AND entry_type = 'sale' GROUP BY account`,
      [payment.id],
    );
    if (!sale.rowCount) return;
    const reversed = -(await c.query(
      `SELECT COALESCE(SUM(amount_halalas), 0)::int AS s FROM ledger_entries WHERE payment_id = $1 AND entry_type = 'refund'`,
      [payment.id],
    )).rows[0].s;
    const delta = target - reversed;
    if (delta <= 0) return;
    const split = Object.fromEntries(['platform_commission', 'store_payable', 'vat_payable'].map((a) => [a, sale.rows.find((r) => r.account === a)?.amount ?? 0]));
    for (const [account, amount] of Object.entries(refundSplit(split, payment.amount_halalas, delta))) {
      if (amount === 0) continue;
      await c.query(
        `INSERT INTO ledger_entries (order_id, payment_id, store_id, account, entry_type, amount_halalas)
         VALUES ($1, $2, $3, $4, 'refund', $5)`,
        [order.id, payment.id, order.store_id, account, amount],
      );
    }
    if (target >= payment.amount_halalas) {
      const newStatus = voided ? 'cancelled' : 'refunded';
      await c.query(`UPDATE orders SET status = $2, updated_at = now() WHERE id = $1`, [order.id, newStatus]);
      order.status = newStatus;
      await c.query(
        `INSERT INTO order_status_history (order_id, from_status, to_status, actor_kind, note) VALUES ($1, $2, $3, 'system', $4)`,
        [order.id, null, newStatus, source],
      );
      hook(c, 'orderReversed', { ...order }, newStatus);
    }
    await audit(c, { action: voided ? 'payment.voided' : 'payment.refunded', entityType: 'payment', entityId: payment.id, details: { order_id: order.id, amount: delta, source } });
  }

  // p is a normalized provider payment: {id, status, amount (halalas), currency,
  // metadata {order_id, payment_id}, method, cardCompany, last4, failureMessage, refunded}.
  async function reconcile(p, { source = 'unknown' } = {}) {
    const followUps = [];
    const result = await withTransaction(db, async (c) => {
      let row = (await c.query('SELECT * FROM payments WHERE provider_payment_id = $1 FOR UPDATE', [p.id])).rows[0];
      if (!row && isUuid(p.metadata.payment_id)) {
        row = (await c.query('SELECT * FROM payments WHERE id = $1 FOR UPDATE', [p.metadata.payment_id])).rows[0];
      }
      if (!row) {
        log.warn({ provider_payment_id: p.id, source }, 'provider payment does not match any FASILY payment');
        return { matched: false };
      }
      const order = (await c.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [row.order_id])).rows[0];

      // Cross-check everything the device could have influenced.
      const problems = [];
      if (p.metadata.order_id !== row.order_id) problems.push('order_id metadata mismatch');
      if (p.metadata.payment_id && p.metadata.payment_id !== row.id) problems.push('payment_id metadata mismatch');
      if (p.amount !== row.amount_halalas) problems.push(`amount ${p.amount} != expected ${row.amount_halalas}`);
      if (p.currency !== row.currency) problems.push(`currency ${p.currency} != ${row.currency}`);
      if (row.provider_payment_id && row.provider_payment_id !== p.id) problems.push('a different provider payment already claimed this checkout');
      if (p.live !== null && p.live !== undefined && p.live !== config.paymentLive) problems.push('test/live mode mismatch');
      if (problems.length) {
        // Keep the provider id (unless another payment claimed this row) so finance can refund it.
        await c.query(
          `UPDATE payments SET status = 'flagged', flag_reason = $2, provider_payment_id = COALESCE(provider_payment_id, $3),
             refunded_halalas = CASE WHEN $4::int IS NOT NULL AND (provider_payment_id IS NULL OR provider_payment_id = $3)
                                     THEN $4::int ELSE refunded_halalas END,
             charged_halalas = CASE WHEN $5::int IS NOT NULL AND (provider_payment_id IS NULL OR provider_payment_id = $3)
                                    THEN $5::int ELSE charged_halalas END,
             updated_at = now()
           WHERE id = $1`,
          [row.id, problems.join('; '), p.id, Number.isInteger(p.refunded) ? p.refunded : null,
            Number.isInteger(p.amount) && p.amount >= 0 ? p.amount : null],
        );
        await audit(c, { action: 'payment.flagged', entityType: 'payment', entityId: row.id, details: { problems, provider_payment_id: p.id, source } });
        log.error({ payment_id: row.id, problems }, 'payment flagged for review');
        return { matched: true, flagged: true, payment: { ...row, status: 'flagged' }, order };
      }

      if (!p.status) return { matched: true, payment: row, order };
      const prev = row.status;
      const next = RANK[p.status] >= RANK[prev] ? p.status : prev;
      const refunded = Number.isInteger(p.refunded) ? p.refunded : row.refunded_halalas;
      const { rows: updated } = await c.query(
        `UPDATE payments SET
           provider_payment_id = $2, status = $3, method = COALESCE($4, method),
           card_company = COALESCE($5, card_company), last4 = COALESCE($6, last4),
           failure_message = $7, refunded_halalas = $8,
           paid_at = CASE WHEN $3 IN ('paid','captured') AND paid_at IS NULL THEN now() ELSE paid_at END,
           updated_at = now()
         WHERE id = $1 RETURNING *`,
        [row.id, p.id, next, p.method, p.cardCompany, p.last4, next === 'failed' ? p.failureMessage ?? 'Payment failed' : null, refunded],
      );
      const payment = updated[0];

      // First time money is captured for this checkout.
      if (CHARGED.has(next) && !CHARGED.has(prev)) {
        if (order.status === 'pending_payment') {
          await c.query(`UPDATE orders SET status = 'new', paid_at = now(), updated_at = now() WHERE id = $1`, [order.id]);
          order.status = 'new';
          await c.query(
            `INSERT INTO order_status_history (order_id, from_status, to_status, actor_kind, note) VALUES ($1, 'pending_payment', 'new', 'system', $2)`,
            [order.id, `paid (${source})`],
          );
          hook(c, 'orderPaid', { ...order });
          const split = saleSplit({ subtotal: order.subtotal_halalas, vat: order.vat_halalas }, order.commission_bps ?? config.COMMISSION_BPS);
          for (const [account, amount] of Object.entries(split)) {
            await c.query(
              `INSERT INTO ledger_entries (order_id, payment_id, store_id, account, entry_type, amount_halalas)
               VALUES ($1, $2, $3, $4, 'sale', $5)`,
              [order.id, payment.id, order.store_id, account, amount],
            );
          }
          await audit(c, { action: 'payment.paid', entityType: 'payment', entityId: payment.id, details: { order_id: order.id, amount: p.amount, method: p.method, source } });
        } else {
          // The order was already paid (or cancelled): this is a second charge. Refund it.
          await c.query(`UPDATE payments SET flag_reason = 'duplicate charge, refunding automatically' WHERE id = $1`, [payment.id]);
          await audit(c, { action: 'payment.duplicate', entityType: 'payment', entityId: payment.id, details: { order_id: order.id, order_status: order.status } });
          followUps.push(() => executeRefund(payment.id, null, 'duplicate', null));
        }
      }

      if (next === 'voided') await applyReversal(c, payment, order, payment.amount_halalas, { voided: true, source });
      else await applyReversal(c, payment, order, payment.refunded_halalas, { source });

      if (next === 'failed' && prev !== 'failed') {
        await audit(c, { action: 'payment.failed', entityType: 'payment', entityId: payment.id, details: { order_id: order.id, message: payment.failure_message, source } });
        hook(c, 'paymentFailed', { ...order }, { ...payment });
      }
      return { matched: true, payment, order };
    });

    for (const run of followUps) await run().catch((err) => log.error({ err: err.message }, 'follow-up failed'));
    return result;
  }

  // ---- 3. Refunds ---------------------------------------------------------------------

  // Asks the provider to refund `amount` halalas (null = everything left) and books it.
  async function executeRefund(paymentId, amount, reason, actor) {
    const row = (await db.query('SELECT * FROM payments WHERE id = $1', [paymentId])).rows[0];
    const remaining = refundableOf(row);
    const value = amount ?? remaining;
    if (value <= 0) throw conflict('fully_refunded', 'This payment is already fully refunded');
    const refundRow = (await db.query(
      `INSERT INTO payment_refunds (payment_id, amount_halalas, reason, requested_by) VALUES ($1, $2, $3, $4) RETURNING id`,
      [row.id, value, reason, actor?.id ?? null],
    )).rows[0];

    let r;
    try {
      r = await provider.refund(row, value, { localRefundId: refundRow.id, reason });
    } catch (err) {
      await db.query(`UPDATE payment_refunds SET status = 'failed', updated_at = now() WHERE id = $1`, [refundRow.id]);
      throw err;
    }
    await db.query(
      `UPDATE payment_refunds SET status = $2, provider_refund_id = $3, updated_at = now() WHERE id = $1`,
      [refundRow.id, r.status, r.providerRefundId],
    );
    if (r.status === 'failed') {
      await audit(db, { actor, action: 'payment.refund_failed', entityType: 'payment', entityId: row.id, details: { amount: value, message: r.message } });
      hook(null, 'refundFailed', { ...row }, r.message);
      throw conflict('refund_failed', r.message || 'The refund was declined by the payment provider');
    }
    // Moyasar returns the updated payment; Tap returns a refund object, so we book it here.
    if (r.payment) return reconcile(r.payment, { source: `refund:${actor?.id ?? 'system'}` });
    return withTransaction(db, async (c) => {
      const p = (await c.query(
        `UPDATE payments SET refunded_halalas = refunded_halalas + $2,
           status = CASE WHEN status = 'flagged' THEN 'flagged' ELSE 'refunded' END, updated_at = now()
         WHERE id = $1 RETURNING *`,
        [row.id, value],
      )).rows[0];
      const order = (await c.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [p.order_id])).rows[0];
      await applyReversal(c, p, order, p.refunded_halalas, { source: `refund:${actor?.id ?? 'system'}` });
      return { matched: true, payment: p, order };
    });
  }

  async function loadForAdmin(paymentId) {
    if (!isUuid(paymentId)) throw notFound('Payment');
    const row = (await db.query('SELECT * FROM payments WHERE id = $1', [paymentId])).rows[0];
    if (!row) throw notFound('Payment');
    if (!row.provider_payment_id) throw conflict('not_charged', 'This payment was never charged');
    return row;
  }

  async function refund(actor, paymentId, { amount, reason }, ip) {
    const row = await loadForAdmin(paymentId);
    // Flagged payments (e.g. charged a wrong amount) can be refunded so the customer is never stuck.
    if (!CHARGED.has(row.status) && !['refunded', 'flagged'].includes(row.status)) {
      throw conflict('not_refundable', `A ${row.status} payment cannot be refunded`);
    }
    const remaining = refundableOf(row);
    if (remaining <= 0) throw conflict('fully_refunded', 'This payment is already fully refunded');
    if (amount !== undefined && amount > remaining) throw badRequest('amount_too_large', `At most ${remaining} halalas can be refunded`);
    await audit(db, { actor, action: 'payment.refund_requested', entityType: 'payment', entityId: row.id, details: { amount: amount ?? remaining, reason }, ip });
    return executeRefund(row.id, amount ?? null, reason, actor);
  }

  // Full refund of whatever was charged for an order (store rejection, admin cancellation).
  async function refundOrder(orderId, reason, actor) {
    const { rows } = await db.query(
      `SELECT id FROM payments WHERE order_id = $1 AND status IN ('paid','captured') ORDER BY created_at`,
      [orderId],
    );
    const results = [];
    for (const p of rows) {
      await audit(db, { actor, action: 'payment.refund_requested', entityType: 'payment', entityId: p.id, details: { reason, automatic: true } });
      results.push(await executeRefund(p.id, null, reason.slice(0, 200), actor ?? null));
    }
    return results;
  }

  async function voidPayment(actor, paymentId, { reason }, ip) {
    const row = await loadForAdmin(paymentId);
    if (!['paid', 'captured', 'authorized'].includes(row.status)) throw conflict('not_voidable', `A ${row.status} payment cannot be voided`);
    await audit(db, { actor, action: 'payment.void_requested', entityType: 'payment', entityId: row.id, details: { reason }, ip });
    const p = await provider.void(row);
    return reconcile(p, { source: `admin_void:${actor.id}` });
  }

  // ---- 4. Webhooks --------------------------------------------------------------------

  // Verifies and stores the event, acknowledges quickly, then processes it. Events that fail
  // to process are retried by processPending().
  async function receiveWebhook(headers, body) {
    const ev = provider.parseWebhook(headers, body);
    if (!ev.ok) return { accepted: false };
    if (ev.ignore || !ev.eventId) return { accepted: true, ignored: true };
    const { secret_token: _drop, ...payload } = body;
    const ins = await db.query(
      `INSERT INTO payment_events (id, provider, type, live, provider_payment_id, payload)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO NOTHING RETURNING id`,
      [ev.eventId, provider.name, ev.type, ev.live, ev.providerPaymentId ?? null, { ...payload, _event: { refund: ev.refund ?? null, verification: ev.verification ?? null } }],
    );
    if (ins.rowCount) track(processEvent(ev.eventId));
    return { accepted: true, duplicate: ins.rowCount === 0 };
  }

  async function processEvent(eventId) {
    const ev = (await db.query('SELECT * FROM payment_events WHERE id = $1', [eventId])).rows[0];
    if (!ev || ev.processed_at) return;
    const meta = ev.payload._event || {};
    try {
      if (ev.live !== null && ev.live !== config.paymentLive) throw new Error('test/live mode mismatch');
      if (meta.verification && provider.verifyWebhook) {
        await provider.verifyWebhook(meta.verification);
        await audit(db, { action: 'webhook.verified', entityType: 'webhook', entityId: meta.verification.webhook_id });
      }
      if (meta.refund) await updateRefundStatus(meta.refund);
      // Never trust the webhook body for amounts or status: read the payment back.
      if (ev.provider_payment_id && !meta.refund) await reconcileById(ev.provider_payment_id, { source: `webhook:${ev.type}` });
      await db.query('UPDATE payment_events SET processed_at = now(), error = NULL WHERE id = $1', [eventId]);
    } catch (err) {
      log.error({ err: err.message, eventId }, 'webhook processing failed');
      await db.query('UPDATE payment_events SET error = $2 WHERE id = $1', [eventId, String(err.message).slice(0, 500)]);
    }
  }

  // A refund we booked as pending was later declined: flag the payment for finance.
  async function updateRefundStatus({ providerRefundId, status }) {
    const r = (await db.query('SELECT * FROM payment_refunds WHERE provider_refund_id = $1', [providerRefundId])).rows[0];
    if (!r || r.status === status) return;
    await db.query(`UPDATE payment_refunds SET status = $2, updated_at = now() WHERE id = $1`, [r.id, status]);
    if (status === 'failed') {
      await db.query(`UPDATE payments SET status = 'flagged', flag_reason = $2, updated_at = now() WHERE id = $1`, [
        r.payment_id,
        `refund ${providerRefundId} failed after being accepted`,
      ]);
      await audit(db, { action: 'payment.refund_failed', entityType: 'payment', entityId: r.payment_id, details: { provider_refund_id: providerRefundId } });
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

  return {
    provider,
    createCheckout,
    reconcile,
    reconcileById,
    receiveWebhook,
    refundOrder,
    processEvent,
    processPending,
    refund,
    voidPayment,
    // Resolves when background webhook processing has finished (used by tests and shutdown).
    drain: () => Promise.allSettled([...inflight]),
  };
}
