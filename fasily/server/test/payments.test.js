import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ENV } from './helpers.js';

let t;
// These tests run the Moyasar provider; test/tap.test.js covers Tap (the default).
before(async () => { t = await setup({ env: { PAYMENT_PROVIDER: 'moyasar' } }); });
after(async () => { await t.teardown(); });

const checkout = async (customer, orderId) => {
  const res = await t.app.inject({ method: 'POST', url: `/v1/orders/${orderId}/checkout`, headers: customer.auth });
  assert.equal(res.statusCode, 200, res.body);
  return res.json();
};
const ledger = async (orderId) =>
  Object.fromEntries((await t.db.query(
    `SELECT account, SUM(amount_halalas)::int AS s FROM ledger_entries WHERE order_id = $1 GROUP BY account`, [orderId],
  )).rows.map((r) => [r.account, r.s]));
const orderStatus = async (id) => (await t.db.query('SELECT status FROM orders WHERE id = $1', [id])).rows[0].status;

test('auth: missing token, unverified phone, suspended account and wrong role are rejected', async () => {
  const noAuth = await t.app.inject({ method: 'GET', url: '/v1/orders' });
  assert.equal(noAuth.statusCode, 401);
  const unverified = await t.createUser({ verified: false });
  assert.equal((await t.app.inject({ method: 'GET', url: '/v1/orders', headers: unverified.auth })).statusCode, 403);
  const suspended = await t.createUser({ status: 'suspended' });
  assert.equal((await t.app.inject({ method: 'GET', url: '/v1/orders', headers: suspended.auth })).statusCode, 403);
  const partner = await t.createUser({ role: 'partner' });
  assert.equal((await t.app.inject({ method: 'GET', url: '/v1/orders', headers: partner.auth })).statusCode, 403);
});

test('orders are priced on the server with 15% VAT, only from approved stores', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c, { quantity: 2 });
  assert.equal(order.subtotal_halalas, 50000);
  assert.equal(order.vat_halalas, 7500);
  assert.equal(order.total_halalas, 57500);
  assert.equal(order.status, 'pending_payment');

  const pending = await t.createStore({ status: 'pending' });
  const res = await t.app.inject({ method: 'POST', url: '/v1/orders', headers: c.auth, payload: { store_id: pending.id, address_id: c.address.id, items: [{ product_id: pending.products[0], quantity: 1 }] } });
  assert.equal(res.statusCode, 404);
});

test('checkout creates a Moyasar intent with the locked server amount and returns only public data', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const s = await checkout(c, order.id);

  assert.equal(s.amount, 28750);
  assert.equal(s.currency, 'SAR');
  assert.equal(s.publishable_api_key, ENV.MOYASAR_PUBLISHABLE_KEY);
  assert.match(s.intent.client_secret, /^pi_secret_/);
  assert.deepEqual(s.methods, ['creditcard', 'applepay', 'stcpay']);
  assert.ok(s.supported_networks.includes('mada'));
  assert.ok(!JSON.stringify(s).includes(ENV.MOYASAR_SECRET_KEY), 'secret key must never be returned');

  const call = t.moyasar.state.calls.find((x) => x.path === '/payment_intents' && x.body.metadata.payment_id === s.payment_id);
  assert.equal(call.body.amount, 28750);
  assert.equal(call.body.callback_url, 'https://api.fasily.test/v1/payments/callback');
  assert.equal(call.body.metadata.order_id, order.id);
  assert.equal(call.auth, `Basic ${Buffer.from('sk_test_secret:').toString('base64')}`);

  // Another customer cannot start checkout for this order.
  const other = await t.createUser();
  assert.equal((await t.app.inject({ method: 'POST', url: `/v1/orders/${order.id}/checkout`, headers: other.auth })).statusCode, 404);
});

test('a new checkout cancels the previous intent', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const first = await checkout(c, order.id);
  await checkout(c, order.id);
  assert.equal(t.moyasar.state.intents.get(first.intent.id).status, 'canceled');
  const { rows } = await t.db.query('SELECT status FROM payments WHERE id = $1', [first.payment_id]);
  assert.equal(rows[0].status, 'canceled');
});

test('card payment (mada/Visa with 3DS): callback reads Moyasar, marks the order paid and writes the ledger', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const s = await checkout(c, order.id);
  const mp = t.moyasar.fulfil(s.intent.id, { status: 'paid', type: 'creditcard' });

  const res = await t.app.inject({ method: 'GET', url: `/v1/payments/callback?id=${mp.id}&status=paid&message=APPROVED` });
  assert.equal(res.statusCode, 303);
  const loc = new URL(res.headers.location);
  assert.equal(loc.origin + loc.pathname, ENV.APP_RETURN_URL);
  assert.equal(loc.searchParams.get('status'), 'paid');
  assert.equal(loc.searchParams.get('order_id'), order.id);

  assert.equal(await orderStatus(order.id), 'new');
  const l = await ledger(order.id);
  assert.deepEqual(l, { platform_commission: 3000, store_payable: 22000, vat_payable: 3750 }); // 12% of 250 SAR
  assert.equal(l.platform_commission + l.store_payable + l.vat_payable, order.total_halalas);

  const p = (await t.db.query('SELECT * FROM payments WHERE id = $1', [s.payment_id])).rows[0];
  assert.equal(p.method, 'creditcard');
  assert.equal(p.last4, '1111');

  // Replaying the callback does not double-book.
  await t.app.inject({ method: 'GET', url: `/v1/payments/callback?id=${mp.id}&status=paid` });
  assert.deepEqual(await ledger(order.id), l);
});

test('the status in the callback URL is ignored: a declined card stays unpaid', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const s = await checkout(c, order.id);
  const mp = t.moyasar.fulfil(s.intent.id, { status: 'failed' });
  const res = await t.app.inject({ method: 'GET', url: `/v1/payments/callback?id=${mp.id}&status=paid` });
  assert.equal(new URL(res.headers.location).searchParams.get('status'), 'failed');
  assert.equal(await orderStatus(order.id), 'pending_payment');
  const p = (await t.db.query('SELECT failure_message FROM payments WHERE id = $1', [s.payment_id])).rows[0];
  assert.equal(p.failure_message, 'DECLINED');
  // The customer can try again with a new checkout.
  await checkout(c, order.id);
});

test('a payment whose amount does not match the order is flagged, not accepted', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const s = await checkout(c, order.id);
  const intent = t.moyasar.state.intents.get(s.intent.id);
  const mp = t.moyasar.paymentFrom(intent, { status: 'paid', amount: 100 });
  await t.app.inject({ method: 'GET', url: `/v1/payments/callback?id=${mp.id}` });
  assert.equal(await orderStatus(order.id), 'pending_payment');
  const p = (await t.db.query('SELECT status, flag_reason FROM payments WHERE id = $1', [s.payment_id])).rows[0];
  assert.equal(p.status, 'flagged');
  assert.match(p.flag_reason, /amount 100/);

  // Finance can still refund the money that was taken.
  const finance = await t.createUser({ role: 'admin', permissions: ['payments:refund'] });
  const r = await t.app.inject({ method: 'POST', url: `/v1/admin/payments/${s.payment_id}/refund`, headers: finance.auth, payload: { reason: 'wrong amount charged' } });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(t.moyasar.state.payments.get(mp.id).refunded, 100);
});

test('Apple Pay: app confirms with the Moyasar payment id; ownership and metadata are enforced', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const s = await checkout(c, order.id);
  const mp = t.moyasar.fulfil(s.intent.id, { status: 'paid', type: 'applepay' });

  const other = await t.createUser();
  const stolen = await t.app.inject({ method: 'POST', url: `/v1/payments/${s.payment_id}/confirm`, headers: other.auth, payload: { provider_payment_id: mp.id } });
  assert.equal(stolen.statusCode, 404);

  // A paid Moyasar payment from a different checkout cannot be used to pay this one.
  const order2 = await t.createOrder(c);
  const s2 = await checkout(c, order2.id);
  const wrong = await t.app.inject({ method: 'POST', url: `/v1/payments/${s2.payment_id}/confirm`, headers: c.auth, payload: { provider_payment_id: mp.id } });
  assert.equal(wrong.statusCode, 403);
  assert.equal(await orderStatus(order2.id), 'pending_payment');

  const ok = await t.app.inject({ method: 'POST', url: `/v1/payments/${s.payment_id}/confirm`, headers: c.auth, payload: { provider_payment_id: mp.id } });
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal(ok.json().payment.status, 'paid');
  assert.equal(ok.json().payment.method, 'applepay');
  assert.equal(ok.json().order_status, 'new');
});

test('STC Pay: confirmed after OTP', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const s = await checkout(c, order.id);
  const mp = t.moyasar.fulfil(s.intent.id, { status: 'paid', type: 'stcpay' });
  const res = await t.app.inject({ method: 'POST', url: `/v1/payments/${s.payment_id}/confirm`, headers: c.auth, payload: { provider_payment_id: mp.id } });
  assert.equal(res.json().payment.method, 'stcpay');
  assert.equal(await orderStatus(order.id), 'new');
});

test('webhook: wrong token is rejected, payment_paid is processed once, duplicates are ignored', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const s = await checkout(c, order.id);
  const mp = t.moyasar.fulfil(s.intent.id, { status: 'paid' });
  const event = { id: 'evt_1', type: 'payment_paid', created_at: new Date().toISOString(), account_name: 'FASILY', live: false, data: mp };

  const bad = await t.app.inject({ method: 'POST', url: '/v1/webhooks/moyasar', payload: { ...event, secret_token: 'nope' } });
  assert.equal(bad.statusCode, 401);

  const good = await t.app.inject({ method: 'POST', url: '/v1/webhooks/moyasar', payload: { ...event, secret_token: ENV.MOYASAR_WEBHOOK_SECRET } });
  assert.equal(good.statusCode, 200);
  await t.app.payments.drain();
  assert.equal(await orderStatus(order.id), 'new');

  const again = await t.app.inject({ method: 'POST', url: '/v1/webhooks/moyasar', payload: { ...event, secret_token: ENV.MOYASAR_WEBHOOK_SECRET } });
  assert.equal(again.statusCode, 200);
  await t.app.payments.drain();
  const stored = (await t.db.query(`SELECT payload, processed_at FROM payment_events WHERE id = 'moyasar:evt_1'`)).rows[0];
  assert.ok(stored.processed_at);
  assert.equal(stored.payload.secret_token, undefined, 'the webhook secret is not stored');
  assert.equal((await t.db.query(`SELECT count(*)::int AS n FROM ledger_entries WHERE order_id = $1`, [order.id])).rows[0].n, 3);
});

test('webhook: a forged payload cannot mark an order paid (the payment is read back from Moyasar)', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const s = await checkout(c, order.id);
  const mp = t.moyasar.fulfil(s.intent.id, { status: 'failed' });
  await t.app.inject({ method: 'POST', url: '/v1/webhooks/moyasar', payload: { id: 'evt_forged', type: 'payment_paid', live: false, secret_token: ENV.MOYASAR_WEBHOOK_SECRET, data: { ...mp, status: 'paid' } } });
  await t.app.payments.drain();
  assert.equal(await orderStatus(order.id), 'pending_payment');
});

test('webhook verification code is sent back to Moyasar automatically', async () => {
  await t.app.inject({ method: 'POST', url: '/v1/webhooks/moyasar', payload: { id: 'evt_verify', type: 'webhook_verification', secret_token: ENV.MOYASAR_WEBHOOK_SECRET, data: { webhook_id: 'c4bc247d-5288-4673-9b40-39c082ac7fbb', verification_code: '482913' } } });
  await t.app.payments.drain();
  assert.deepEqual(t.moyasar.state.verified.at(-1), { id: 'c4bc247d-5288-4673-9b40-39c082ac7fbb', code: '482913' });
});

test('a second charge for an already paid order is refunded automatically', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const s1 = await checkout(c, order.id);
  const s2 = await checkout(c, order.id); // e.g. two devices
  const p1 = t.moyasar.fulfil(s1.intent.id, { status: 'paid' }); // fulfilled before cancel reached Moyasar
  const p2 = t.moyasar.fulfil(s2.intent.id, { status: 'paid' });
  await t.app.inject({ method: 'GET', url: `/v1/payments/callback?id=${p2.id}` });
  await t.app.inject({ method: 'GET', url: `/v1/payments/callback?id=${p1.id}` });
  assert.equal(await orderStatus(order.id), 'new');
  assert.equal(t.moyasar.state.payments.get(p1.id).status, 'refunded');
  const row = (await t.db.query('SELECT status FROM payments WHERE id = $1', [s1.payment_id])).rows[0];
  assert.equal(row.status, 'refunded');
  assert.equal((await ledger(order.id)).store_payable, 22000, 'ledger counts the order once');
});

test('admin refunds: permission required, partial then full refund reverses the ledger and audits', async () => {
  const c = await t.createUser();
  const order = await t.createOrder(c);
  const s = await checkout(c, order.id);
  const mp = t.moyasar.fulfil(s.intent.id, { status: 'paid' });
  await t.app.inject({ method: 'GET', url: `/v1/payments/callback?id=${mp.id}` });

  const support = await t.createUser({ role: 'admin', permissions: ['payments:read'] });
  const denied = await t.app.inject({ method: 'POST', url: `/v1/admin/payments/${s.payment_id}/refund`, headers: support.auth, payload: { reason: 'customer request' } });
  assert.equal(denied.statusCode, 403);
  const customerTry = await t.app.inject({ method: 'POST', url: `/v1/admin/payments/${s.payment_id}/refund`, headers: c.auth, payload: { reason: 'please' } });
  assert.equal(customerTry.statusCode, 403);

  const finance = await t.createUser({ role: 'admin', permissions: ['payments:read', 'payments:refund'] });
  const partial = await t.app.inject({ method: 'POST', url: `/v1/admin/payments/${s.payment_id}/refund`, headers: finance.auth, payload: { amount: 10000, reason: 'late delivery' } });
  assert.equal(partial.statusCode, 200, partial.body);
  assert.equal(partial.json().payment.refunded_halalas, 10000);
  assert.equal(partial.json().order_status, 'new');
  let l = await ledger(order.id);
  assert.equal(l.platform_commission + l.store_payable + l.vat_payable, order.total_halalas - 10000);

  const tooMuch = await t.app.inject({ method: 'POST', url: `/v1/admin/payments/${s.payment_id}/refund`, headers: finance.auth, payload: { amount: 999999, reason: 'x x x' } });
  assert.equal(tooMuch.statusCode, 400);

  const owner = await t.createUser({ role: 'super_admin' });
  const full = await t.app.inject({ method: 'POST', url: `/v1/admin/payments/${s.payment_id}/refund`, headers: owner.auth, payload: { reason: 'order cancelled' } });
  assert.equal(full.statusCode, 200, full.body);
  assert.equal(full.json().order_status, 'refunded');
  l = await ledger(order.id);
  assert.deepEqual(l, { platform_commission: 0, store_payable: 0, vat_payable: 0 });

  const audits = (await t.db.query(`SELECT action, actor_user_id FROM audit_logs WHERE entity_id = $1 ORDER BY id`, [s.payment_id])).rows;
  assert.ok(audits.some((a) => a.action === 'payment.refund_requested' && a.actor_user_id === finance.id));
  assert.ok(audits.some((a) => a.action === 'payment.refunded'));
});

test('Apple Pay merchant validation only forwards Apple gateway URLs for the registered domain', async () => {
  const bad = await t.app.inject({ method: 'POST', url: '/v1/payments/applepay/validate-merchant', payload: { validation_url: 'https://evil.example.com/session' } });
  assert.equal(bad.statusCode, 400);
  const ok = await t.app.inject({ method: 'POST', url: '/v1/payments/applepay/validate-merchant', payload: { validation_url: 'https://apple-pay-gateway.apple.com/paymentservices/paymentSession' } });
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal(ok.json().merchantSessionIdentifier, 'SSH_TEST');
  const call = t.moyasar.state.calls.find((x) => x.path === '/applepay/initiate');
  assert.equal(call.body.publishable_api_key, ENV.MOYASAR_PUBLISHABLE_KEY);
  assert.equal(call.body.domain_name, 'app.fasily.test');
});

test('admin list shows flagged payments to finance staff only', async () => {
  const finance = await t.createUser({ role: 'admin', permissions: ['payments:read'] });
  const res = await t.app.inject({ method: 'GET', url: '/v1/admin/payments?status=flagged', headers: finance.auth });
  assert.equal(res.statusCode, 200);
  assert.ok(res.json().payments.every((p) => p.status === 'flagged'));
  const staff = await t.createUser({ role: 'admin' });
  assert.equal((await t.app.inject({ method: 'GET', url: '/v1/admin/payments', headers: staff.auth })).statusCode, 403);
});
