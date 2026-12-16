// Tap Payments (the default provider): hosted checkout, return with tap_id, hashstring
// webhooks, native Apple Pay tokens, refunds and duplicate charges.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ENV } from './helpers.js';

let t;
before(async () => { t = await setup(); });
after(async () => { await t.teardown(); });

const checkout = async (customer, orderId, payload) => {
  const res = await t.app.inject({ method: 'POST', url: `/v1/orders/${orderId}/checkout`, headers: customer.auth, payload });
  assert.equal(res.statusCode, 200, res.body);
  return res.json();
};
const orderStatus = async (id) => (await t.db.query('SELECT status FROM orders WHERE id = $1', [id])).rows[0].status;
const payment = async (id) => (await t.db.query('SELECT * FROM payments WHERE id = $1', [id])).rows[0];
const ledger = async (orderId) =>
  Object.fromEntries((await t.db.query(
    `SELECT account, SUM(amount_halalas)::int AS s FROM ledger_entries WHERE order_id = $1 GROUP BY account`, [orderId],
  )).rows.map((r) => [r.account, r.s]));
const webhook = (body, hash = t.tap.sign(body)) =>
  t.app.inject({ method: 'POST', url: '/v1/webhooks/tap', headers: { hashstring: hash }, payload: body });

test('tap checkout: server-priced charge on the hosted page (src_all) with redirect and webhook URLs', async () => {
  const c = await t.createUser();
  await t.db.query(`UPDATE users SET full_name = 'Abdullah Al Harbi', email = 'customer@example.com' WHERE id = $1`, [c.id]);
  const order = await t.createOrder(c);
  const s = await checkout(c, order.id);

  assert.equal(s.provider, 'tap');
  assert.equal(s.amount, 28750);
  assert.equal(s.status, 'initiated');
  assert.match(s.redirect_url, /^https:\/\/checkout\.payments\.tap\.company\//);
  assert.ok(!JSON.stringify(s).includes(ENV.TAP_SECRET_KEY), 'no secret key in the response');

  const call = t.tap.state.calls.find((x) => x.path === '/charges' && x.body.metadata.payment_id === s.payment_id);
  assert.equal(call.body.amount, 287.5, 'Tap amounts are decimal SAR, not halalas');
  assert.equal(call.body.currency, 'SAR');
  assert.deepEqual(call.body.source, { id: 'src_all' });
  assert.equal(call.body.redirect.url, 'https://api.fasily.test/v1/payments/callback');
  assert.equal(call.body.post.url, 'https://api.fasily.test/v1/webhooks/tap');
  assert.equal(call.body.reference.idempotent, s.payment_id);
  assert.equal(call.body.metadata.order_id, order.id);
  assert.equal(call.body.customer.first_name, 'Abdullah');
  assert.equal(call.body.customer.last_name, 'Al Harbi');
  assert.equal(call.body.customer.email, 'customer@example.com');
  assert.equal(call.body.customer.phone.country_code, '966');
  assert.match(call.body.customer.phone.number, /^5\d{8}$/);
  assert.equal(call.body.threeDSecure, true);
});

test('tap checkout validates the payment method options', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const bad = async (payload) => (await t.app.inject({ method: 'POST', url: `/v1/orders/${order.id}/checkout`, headers: c.auth, payload })).statusCode;
  assert.equal(await bad({ source: 'src_bitcoin' }), 400);
  assert.equal(await bad({ card_token: 'not-a-token' }), 400);
  assert.equal(await bad({ source: 'src_all', card_token: 'tok_abcdef123' }), 400);
  assert.equal(await bad({ apple_pay_token: { data: 'x' } }), 400);
  const mada = await checkout(c, order.id, { source: 'src_sa.mada' });
  assert.deepEqual(t.tap.state.calls.findLast((x) => x.path === '/charges').body.source, { id: 'src_sa.mada' });
  assert.equal(mada.status, 'initiated');
});

test('tap return: the callback reads the charge from Tap (tap_id), marks the order paid and writes the ledger', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const s = await checkout(c, order.id);
  const chargeId = (await payment(s.payment_id)).provider_payment_id;
  t.tap.complete(chargeId, { status: 'CAPTURED', method: 'MADA' });

  const res = await t.app.inject({ method: 'GET', url: `/v1/payments/callback?tap_id=${chargeId}` });
  assert.equal(res.statusCode, 303);
  const loc = new URL(res.headers.location);
  assert.equal(loc.origin + loc.pathname, ENV.APP_RETURN_URL);
  assert.equal(loc.searchParams.get('status'), 'paid');
  assert.equal(loc.searchParams.get('order_id'), order.id);

  assert.equal(await orderStatus(order.id), 'new');
  const p = await payment(s.payment_id);
  assert.equal(p.status, 'paid');
  assert.equal(p.method, 'mada');
  assert.equal(p.last4, '1111');
  assert.equal(p.live, false);
  assert.deepEqual(await ledger(order.id), { platform_commission: 3000, store_payable: 22000, vat_payable: 3750 });

  // A second checkout on a paid order is refused.
  const again = await t.app.inject({ method: 'POST', url: `/v1/orders/${order.id}/checkout`, headers: c.auth });
  assert.equal(again.statusCode, 409);
});

test('tap return: a declined charge leaves the order unpaid, whatever the URL says', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const s = await checkout(c, order.id);
  const chargeId = (await payment(s.payment_id)).provider_payment_id;
  t.tap.complete(chargeId, { status: 'DECLINED' });
  const res = await t.app.inject({ method: 'GET', url: `/v1/payments/callback?tap_id=${chargeId}&status=CAPTURED` });
  assert.equal(new URL(res.headers.location).searchParams.get('status'), 'failed');
  assert.equal(await orderStatus(order.id), 'pending_payment');
  assert.equal((await payment(s.payment_id)).failure_message, 'Declined');

  const junk = await t.app.inject({ method: 'GET', url: '/v1/payments/callback?tap_id=../../etc' });
  assert.equal(new URL(junk.headers.location).searchParams.get('status'), 'pending', 'a malformed id is never sent to Tap');
});

test('tap confirm: only the owner can confirm, with a well-formed charge id', async () => {
  const c = await t.createUser();
  const other = await t.createUser();
  const order = await t.createOrder(c);
  const s = await checkout(c, order.id);
  const chargeId = (await payment(s.payment_id)).provider_payment_id;
  t.tap.complete(chargeId);

  const url = `/v1/payments/${s.payment_id}/confirm`;
  assert.equal((await t.app.inject({ method: 'POST', url, headers: c.auth, payload: { provider_payment_id: 'pay_123' } })).statusCode, 400);
  assert.equal((await t.app.inject({ method: 'POST', url, headers: other.auth, payload: { provider_payment_id: chargeId } })).statusCode, 404);
  const ok = await t.app.inject({ method: 'POST', url, headers: c.auth, payload: { provider_payment_id: chargeId } });
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal(ok.json().payment.status, 'paid');
  assert.equal(ok.json().order_status, 'new');
});

test('tap webhook: the hashstring is verified, the charge is re-read from Tap, duplicates are ignored', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const s = await checkout(c, order.id);
  const chargeId = (await payment(s.payment_id)).provider_payment_id;

  // Signed with the wrong key, or claiming CAPTURED while Tap still says INITIATED.
  const forged = { ...t.tap.state.charges.get(chargeId), status: 'CAPTURED' };
  assert.equal((await webhook(forged, t.tap.sign(forged, 'sk_test_wrong'))).statusCode, 401);
  assert.equal((await webhook(forged, '')).statusCode, 401);
  assert.equal((await webhook(forged)).statusCode, 200);
  await t.app.payments.drain();
  assert.equal(await orderStatus(order.id), 'pending_payment', 'the webhook body alone is never trusted');

  const charge = t.tap.complete(chargeId);
  // Same id+status as the forged event: already stored, so Tap's retry is a duplicate.
  assert.equal((await webhook(charge)).json().received, true);
  await t.app.payments.drain();
  const r = await t.app.payments.processPending();
  await t.app.payments.drain();
  void r;
  // The event was processed when the charge was still INITIATED; the sweep or the return
  // URL picks up the capture.
  await t.app.inject({ method: 'GET', url: `/v1/payments/callback?tap_id=${chargeId}` });
  assert.equal(await orderStatus(order.id), 'new');

  const stored = (await t.db.query(`SELECT count(*)::int AS n FROM payment_events WHERE id = $1`, [`tap:${chargeId}:CAPTURED`])).rows[0];
  assert.equal(stored.n, 1);
  assert.equal((await t.db.query(`SELECT count(*)::int AS n FROM ledger_entries WHERE order_id = $1`, [order.id])).rows[0].n, 3);
});

test('tap webhook: a captured charge marks the order paid without the customer returning', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const s = await checkout(c, order.id);
  const chargeId = (await payment(s.payment_id)).provider_payment_id;
  const charge = t.tap.complete(chargeId, { method: 'VISA' });
  assert.equal((await webhook(charge)).statusCode, 200);
  await t.app.payments.drain();
  assert.equal(await orderStatus(order.id), 'new');
  assert.equal((await payment(s.payment_id)).card_company, 'visa');
});

test('tap Apple Pay (native): the PKPayment token becomes a Tap token and is charged at once', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const token = {
    version: 'EC_v1',
    data: 'ZW5jcnlwdGVkLXBheW1lbnQtZGF0YQ==',
    signature: 'c2lnbmF0dXJl',
    header: { ephemeralPublicKey: 'a2V5', publicKeyHash: 'aGFzaA==', transactionId: 'abc123' },
  };
  const s = await checkout(c, order.id, { apple_pay_token: token });
  assert.equal(s.status, 'paid');
  assert.equal(s.redirect_url, null);
  assert.deepEqual(t.tap.state.tokens.at(-1), { type: 'applepay', token_data: token });
  const call = t.tap.state.calls.findLast((x) => x.path === '/charges');
  assert.match(call.body.source.id, /^tok_/);
  assert.equal(await orderStatus(order.id), 'new');
  assert.equal((await payment(s.payment_id)).method, 'apple_pay');
});

test('tap amount mismatch is flagged and finance refunds exactly what was charged', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const s = await checkout(c, order.id);
  const chargeId = (await payment(s.payment_id)).provider_payment_id;
  t.tap.complete(chargeId, { amount: 1 });
  await t.app.inject({ method: 'GET', url: `/v1/payments/callback?tap_id=${chargeId}` });
  assert.equal(await orderStatus(order.id), 'pending_payment');
  const p = await payment(s.payment_id);
  assert.equal(p.status, 'flagged');
  assert.equal(p.charged_halalas, 100);

  const finance = await t.createUser({ role: 'admin', permissions: ['payments:refund'] });
  const r = await t.app.inject({ method: 'POST', url: `/v1/admin/payments/${s.payment_id}/refund`, headers: finance.auth, payload: { reason: 'wrong amount charged' } });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(t.tap.state.calls.findLast((x) => x.path === '/refunds').body.amount, 1);
  assert.equal((await payment(s.payment_id)).refunded_halalas, 100);
});

test('tap refunds: partial then full refund reverses the ledger; refund webhooks are accepted; void is refused', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const s = await checkout(c, order.id);
  const chargeId = (await payment(s.payment_id)).provider_payment_id;
  t.tap.complete(chargeId);
  await t.app.inject({ method: 'GET', url: `/v1/payments/callback?tap_id=${chargeId}` });

  const viewer = await t.createUser({ role: 'admin', permissions: ['payments:read'] });
  const finance = await t.createUser({ role: 'admin', permissions: ['payments:refund'] });
  const url = `/v1/admin/payments/${s.payment_id}/refund`;
  assert.equal((await t.app.inject({ method: 'POST', url, headers: viewer.auth, payload: { amount: 100, reason: 'x' } })).statusCode, 403);

  const part = await t.app.inject({ method: 'POST', url, headers: finance.auth, payload: { amount: 5750, reason: 'alteration not possible' } });
  assert.equal(part.statusCode, 200, part.body);
  const refundCall = t.tap.state.calls.findLast((x) => x.path === '/refunds');
  assert.equal(refundCall.body.charge_id, chargeId);
  assert.equal(refundCall.body.amount, 57.5);
  assert.equal(refundCall.body.reason, 'requested_by_customer');
  assert.equal(await orderStatus(order.id), 'new');

  const tooMuch = await t.app.inject({ method: 'POST', url, headers: finance.auth, payload: { amount: 30000, reason: 'x' } });
  assert.equal(tooMuch.statusCode, 400);

  const rest = await t.app.inject({ method: 'POST', url, headers: finance.auth, payload: { reason: 'order cancelled' } });
  assert.equal(rest.statusCode, 200, rest.body);
  assert.equal(await orderStatus(order.id), 'refunded');
  const p = await payment(s.payment_id);
  assert.equal(p.status, 'refunded');
  assert.equal(p.refunded_halalas, 28750);
  const l = await ledger(order.id);
  assert.deepEqual(l, { platform_commission: 0, store_payable: 0, vat_payable: 0 });
  const refunds = (await t.db.query(`SELECT status, provider_refund_id FROM payment_refunds WHERE payment_id = $1`, [s.payment_id])).rows;
  assert.equal(refunds.length, 2);
  assert.ok(refunds.every((r) => r.status === 'succeeded' && r.provider_refund_id.startsWith('re_')));

  // Tap's refund webhook (object "refund") is verified and recorded without double-booking.
  const refundObj = t.tap.state.refunds.get(refunds[0].provider_refund_id);
  assert.equal((await webhook(refundObj)).statusCode, 200);
  await t.app.payments.drain();
  assert.equal((await payment(s.payment_id)).refunded_halalas, 28750);

  const v = await t.app.inject({ method: 'POST', url: `/v1/admin/payments/${s.payment_id}/void`, headers: finance.auth, payload: { reason: 'customer cancelled order' } });
  assert.equal(v.statusCode, 409);
});

test('tap: a second captured charge for an already paid order is refunded automatically', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const s1 = await checkout(c, order.id);
  const s2 = await checkout(c, order.id);
  const ch1 = (await payment(s1.payment_id)).provider_payment_id;
  const ch2 = (await payment(s2.payment_id)).provider_payment_id;
  assert.notEqual(ch1, ch2);
  t.tap.complete(ch1);
  t.tap.complete(ch2);
  await t.app.inject({ method: 'GET', url: `/v1/payments/callback?tap_id=${ch1}` });
  await t.app.inject({ method: 'GET', url: `/v1/payments/callback?tap_id=${ch2}` });
  await t.app.payments.drain();

  assert.equal(await orderStatus(order.id), 'new');
  const refund = t.tap.state.calls.findLast((x) => x.path === '/refunds');
  assert.equal(refund.body.charge_id, ch2);
  assert.equal(refund.body.reason, 'duplicate');
  assert.equal(refund.body.amount, 287.5);
  const p2 = await payment(s2.payment_id);
  assert.equal(p2.status, 'refunded');
  assert.match(p2.flag_reason, /duplicate/);
  assert.equal(p2.refunded_halalas, 28750);
  assert.deepEqual(await ledger(order.id), { platform_commission: 3000, store_payable: 22000, vat_payable: 3750 });
});

test('tap: Apple Pay web merchant validation is Moyasar-only, and the Moyasar webhook path is not exposed', async () => {
  const r = await t.app.inject({ method: 'POST', url: '/v1/payments/applepay/validate-merchant', payload: { validation_url: 'https://apple-pay-gateway.apple.com/paymentservices/startSession' } });
  assert.equal(r.statusCode, 404);
  assert.equal((await t.app.inject({ method: 'POST', url: '/v1/webhooks/moyasar', payload: {} })).statusCode, 404);
});
