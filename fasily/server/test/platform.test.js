// End-to-end journeys across the five FASILY systems: accounts (OTP), visitor mode,
// store and Al-Mufassal onboarding with verification, the order workflow, privacy rules,
// SUNMI V2 devices, Super Admin, support and notifications.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

let t;
before(async () => { t = await setup(); });
after(async () => { await t.teardown(); });

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]).toString('base64');
const VALID_IBAN = 'SA0380000000608010167519';
// Builds a checksum-valid Saudi IBAN from a random account number (each test account gets its own).
function makeIban() {
  const bban = '80' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0') + String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
  const numeric = (bban + 'SA00').replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  let rem = 0;
  for (const ch of numeric) rem = (rem * 10 + Number(ch)) % 97;
  return `SA${String(98 - rem).padStart(2, '0')}${bban}`;
}
const OTHER_IBAN = makeIban();
const future = (days) => new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10);

// Anonymous calls get a distinct client IP so per-IP limits do not leak between tests.
let ipSeq = 0;
const api = async (method, url, auth, payload, expected) => {
  const res = await t.app.inject({ method, url, headers: auth?.auth ?? auth ?? {}, payload, remoteAddress: `10.0.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}` });
  if (expected !== undefined) assert.equal(res.statusCode, expected, `${method} ${url}: ${res.body}`);
  return res;
};
const notificationsOf = async (userId) => {
  await t.app.drain();
  return (await t.db.query('SELECT type, title_ar, data FROM notifications WHERE user_id = $1 ORDER BY id', [userId])).rows;
};
const staff = (permissions) => t.createUser({ role: 'admin', permissions, fullName: 'Staff Member' });

async function signInWithOtp(phone) {
  await api('POST', '/v1/auth/otp/request', null, { phone }, 200);
  const code = t.outbox.sms.findLast((m) => m.phone === phone).code;
  return (await api('POST', '/v1/auth/otp/verify', null, { phone, code }, 200)).json();
}

async function upload(user, kind, file = PDF) {
  return (await api('POST', '/v1/documents', user, { kind, file }, 201)).json();
}

async function verifyEmail(user, email) {
  await api('POST', '/v1/me/email', user, { email }, 200);
  const token = t.outbox.email.findLast((m) => m.to === email).token;
  await api('POST', '/v1/auth/email/verify', null, { token: decodeURIComponent(token) }, 200);
}

// Passes every manual check for an applicant as a reviewer would after checking sources.
async function passManualChecks(reviewer, subjectType, subjectId) {
  const { rows } = await t.db.query(
    `SELECT id FROM verification_checks WHERE subject_type = $1 AND subject_id = $2 AND check_type NOT IN ('phone','email')`,
    [subjectType, subjectId],
  );
  for (const r of rows) {
    await api('POST', `/v1/admin/verifications/${r.id}`, reviewer, { result: 'passed', note: 'Checked against the official source; details match.' }, 200);
  }
}

async function applyAsStore(owner, { iban = makeIban(), cr = String(Math.floor(1e9 + Math.random() * 8e9)) } = {}) {
  const crDoc = await upload(owner, 'cr_certificate');
  const ibanDoc = await upload(owner, 'iban_certificate');
  return api('PUT', '/v1/partner/application', owner, {
    store_name: 'Al Asil Tailoring',
    trade_name: 'Al Asil Tailoring Est.',
    owner_name: 'Abdullah Al Harbi',
    contact_email: `store${Date.now()}@example.com`,
    cr_number: cr,
    cr_expiry: future(400),
    vat_number: '300000000000003',
    national_address: { building_no: '1234', street: 'King Fahd Rd', district: 'Al Olaya', city: 'Riyadh', postal_code: '12211', additional_no: '5678' },
    iban,
    bank_name: 'Al Rajhi Bank',
    documents: { cr_certificate: crDoc.id, iban_certificate: ibanDoc.id },
  });
}

async function approvedStoreWithProduct() {
  const owner = await t.createUser({ role: 'partner', fullName: 'Store Owner Name' });
  const app = (await applyAsStore(owner)).json();
  const reviewer = await staff(['partners:review', 'partners:read', 'verifications:review']);
  await verifyEmail(owner, `owner${Date.now()}${Math.random()}@example.com`);
  await passManualChecks(reviewer, 'store', app.id);
  await api('POST', `/v1/admin/partners/${app.id}/decision`, reviewer, { status: 'under_review' }, 200);
  await api('POST', `/v1/admin/partners/${app.id}/decision`, reviewer, { status: 'approved' }, 200);
  const product = (await api('POST', '/v1/partner/products', owner, {
    name: 'Classic white thobe', fabric_type: 'Japanese cotton', color: 'White', collar_type: 'Saudi', cuff_type: 'Buttons',
    price_halalas: 30000, tailoring_days: 7,
  }, 201)).json();
  return { owner, storeId: app.id, product };
}

async function paidOrder(customer, store) {
  const order = await t.createOrder(customer, { store: { id: store.storeId, products: [store.product.id] } });
  const s = (await api('POST', `/v1/orders/${order.id}/checkout`, customer, undefined, 200)).json();
  const chargeId = (await t.db.query('SELECT provider_payment_id FROM payments WHERE id = $1', [s.payment_id])).rows[0].provider_payment_id;
  t.tap.complete(chargeId);
  await api('GET', `/v1/payments/callback?tap_id=${chargeId}`, null, undefined, 303);
  await t.app.drain();
  return order;
}

// ------------------------------------------------------------------- accounts

test('accounts: OTP sign-up, sign-in, refresh rotation, reuse detection and logout', async () => {
  const phone = '0551234567';
  const unknown = await signInWithOtp(phone);
  assert.equal(unknown.registration_required, true);
  assert.ok(!JSON.stringify(t.outbox.sms.at(-1)).includes('undefined'));

  // Staff roles cannot self-register; name must be a full name.
  assert.equal((await api('POST', '/v1/auth/register', null, { registration_token: unknown.registration_token, role: 'admin', full_name: 'Abdullah Saleh', accept_terms: true })).statusCode, 400);
  assert.equal((await api('POST', '/v1/auth/register', null, { registration_token: unknown.registration_token, role: 'customer', full_name: 'Abdullah', accept_terms: true })).statusCode, 400);
  const reg = (await api('POST', '/v1/auth/register', null, { registration_token: unknown.registration_token, role: 'customer', full_name: 'Abdullah Saleh', accept_terms: true }, 201)).json();
  assert.equal(reg.user.role, 'customer');
  const me = (await api('GET', '/v1/me', { authorization: `Bearer ${reg.access_token}` }, undefined, 200)).json();
  assert.equal(me.phone, phone);
  assert.equal((await api('POST', '/v1/auth/register', null, { registration_token: unknown.registration_token, role: 'customer', full_name: 'Abdullah Saleh', accept_terms: true })).statusCode, 409);

  // Resend is throttled; a wrong code is rejected.
  await t.db.query(`UPDATE otp_codes SET created_at = created_at - interval '2 minutes' WHERE phone = $1`, [phone]);
  await api('POST', '/v1/auth/otp/request', null, { phone }, 200);
  assert.equal((await api('POST', '/v1/auth/otp/request', null, { phone })).statusCode, 429);
  const good = t.outbox.sms.at(-1).code;
  const bad = good === '000000' ? '111111' : '000000';
  assert.equal((await api('POST', '/v1/auth/otp/verify', null, { phone, code: bad })).statusCode, 400);
  const login = (await api('POST', '/v1/auth/otp/verify', null, { phone, code: good }, 200)).json();
  assert.ok(login.access_token && login.refresh_token);
  assert.equal((await api('POST', '/v1/auth/otp/verify', null, { phone, code: good })).statusCode, 400, 'codes are single-use');

  const r1 = (await api('POST', '/v1/auth/refresh', null, { refresh_token: login.refresh_token }, 200)).json();
  assert.notEqual(r1.refresh_token, login.refresh_token);
  // Replaying the old refresh token revokes every session of the account.
  assert.equal((await api('POST', '/v1/auth/refresh', null, { refresh_token: login.refresh_token })).statusCode, 401);
  assert.equal((await api('GET', '/v1/me', { authorization: `Bearer ${r1.access_token}` })).statusCode, 401);

  const again = (await api('POST', '/v1/auth/otp/verify', null, { phone, code: await (async () => {
    await t.db.query(`UPDATE otp_codes SET created_at = created_at - interval '2 minutes' WHERE phone = $1`, [phone]);
    await t.db.query(`DELETE FROM otp_codes WHERE phone = $1`, [phone]);
    await api('POST', '/v1/auth/otp/request', null, { phone }, 200);
    return t.outbox.sms.at(-1).code;
  })() }, 200)).json();
  const auth = { authorization: `Bearer ${again.access_token}` };
  await api('POST', '/v1/auth/logout', auth, {}, 200);
  assert.equal((await api('GET', '/v1/me', auth)).statusCode, 401, 'logout ends the session immediately');
});

test('accounts: suspended users are locked out at once and cannot sign in', async () => {
  const c = await t.createUser();
  const admin = await staff(['users:suspend']);
  await api('POST', `/v1/admin/users/${c.id}/suspend`, admin, { reason: 'fraudulent orders' }, 200);
  assert.equal((await api('GET', '/v1/me', c)).statusCode, 401);
  await api('POST', '/v1/auth/otp/request', null, { phone: c.phone }, 200);
  const code = t.outbox.sms.at(-1).code;
  assert.equal((await api('POST', '/v1/auth/otp/verify', null, { phone: c.phone, code })).statusCode, 403);
  const other = await staff(['users:suspend']);
  assert.equal((await api('POST', `/v1/admin/users/${other.id}/suspend`, admin, { reason: 'x reason' })).statusCode, 403, 'staff cannot suspend staff');
});

// ------------------------------------------------------------------- visitor mode

test('visitor: browses approved stores and products without an account, cannot order', async () => {
  const store = await approvedStoreWithProduct();
  const hidden = await t.createStore({ status: 'pending' });
  const list = (await api('GET', '/v1/catalog/stores', null, undefined, 200)).json().stores;
  assert.ok(list.some((s) => s.id === store.storeId));
  assert.ok(!list.some((s) => s.id === hidden.id), 'stores are hidden until approved');
  assert.equal((await api('GET', `/v1/catalog/stores/${hidden.id}`)).statusCode, 404);
  const products = (await api('GET', `/v1/catalog/stores/${store.storeId}/products`, null, undefined, 200)).json().products;
  assert.equal(products[0].price_halalas, 30000);
  assert.equal(products[0].collar_type, 'Saudi');
  const detail = (await api('GET', `/v1/catalog/stores/${store.storeId}`, null, undefined, 200)).json();
  assert.equal(detail.iban, undefined);
  assert.equal(detail.cr_number, undefined);

  for (const [m, u] of [['POST', '/v1/orders'], ['GET', '/v1/measurements'], ['GET', '/v1/me/addresses'], ['POST', '/v1/measurements/manual']]) {
    assert.equal((await api(m, u, null, {})).statusCode, 401, `${m} ${u} needs an account`);
  }
});

// ------------------------------------------------------------------- partner onboarding

test('partner: application is validated, verified check by check, and approved only when everything passed', async () => {
  const reviewer = await staff(['partners:read', 'partners:review', 'verifications:review', 'documents:read']);
  const owner = await t.createUser({ role: 'partner', fullName: 'Khalid Al Otaibi' });
  const crDoc = await upload(owner, 'cr_certificate');
  const ibanDoc = await upload(owner, 'iban_certificate');
  assert.equal((await api('POST', '/v1/documents', owner, { kind: 'cr_certificate', file: Buffer.from('<html>').toString('base64') })).statusCode, 400, 'content type is sniffed');
  const base = {
    store_name: 'Zak Thobes', trade_name: 'Zak Thobes Co.', owner_name: 'Khalid Al Otaibi', contact_email: 'zak@example.com',
    cr_number: '1010123456', cr_expiry: future(400),
    national_address: { building_no: '1234', street: 'Tahlia St', district: 'Al Olaya', city: 'Riyadh', postal_code: '12211', additional_no: '5678' },
    iban: VALID_IBAN, bank_name: 'Al Rajhi Bank', documents: { cr_certificate: crDoc.id, iban_certificate: ibanDoc.id },
  };
  assert.equal((await api('PUT', '/v1/partner/application', owner, { ...base, iban: 'SA0380000000608010167518' })).statusCode, 400, 'IBAN checksum');
  assert.equal((await api('PUT', '/v1/partner/application', owner, { ...base, cr_expiry: future(5) })).statusCode, 400, 'expiring CR');
  assert.equal((await api('PUT', '/v1/partner/application', owner, { ...base, documents: { cr_certificate: ibanDoc.id, iban_certificate: crDoc.id } })).statusCode, 400, 'document kinds');
  const app = (await api('PUT', '/v1/partner/application', owner, base, 200)).json();
  assert.equal(app.status, 'pending');
  assert.equal(app.iban, 'SA** **** **** **** **** 7519');
  assert.ok(!JSON.stringify(app).includes(VALID_IBAN));
  assert.deepEqual(app.checks.find((c) => c.check === 'phone'), { check: 'phone', status: 'passed' });
  assert.equal(app.checks.find((c) => c.check === 'commercial_registration').status, 'pending');
  const raw = (await t.db.query('SELECT iban_enc FROM stores WHERE id = $1', [app.id])).rows[0];
  assert.ok(!raw.iban_enc.includes('0608010167519'), 'IBAN is encrypted at rest');

  // Staff notified; RBAC on review.
  assert.ok((await notificationsOf(reviewer.id)).some((n) => n.type === 'admin_new_partner'));
  const support = await staff(['support:read']);
  assert.equal((await api('GET', `/v1/admin/partners/${app.id}`, support)).statusCode, 403);
  assert.equal((await api('POST', `/v1/admin/partners/${app.id}/decision`, support, { status: 'approved' })).statusCode, 403);

  await api('POST', `/v1/admin/partners/${app.id}/decision`, reviewer, { status: 'under_review' }, 200);
  const blocked = await api('POST', `/v1/admin/partners/${app.id}/decision`, reviewer, { status: 'approved' });
  assert.equal(blocked.statusCode, 409);
  assert.ok(blocked.json().error.details.blockers.some((b) => b.includes('commercial_registration')));

  // A check needs a real note; phone/email cannot be passed by staff.
  const checks = (await api('GET', `/v1/admin/partners/${app.id}`, reviewer, undefined, 200)).json().checks;
  const cr = checks.find((c) => c.check === 'commercial_registration');
  assert.equal((await api('POST', `/v1/admin/verifications/${cr.id}`, reviewer, { result: 'passed', note: 'ok' })).statusCode, 400);
  const email = checks.find((c) => c.check === 'email');
  assert.equal((await api('POST', `/v1/admin/verifications/${email.id}`, reviewer, { result: 'passed', note: 'looks fine to me' })).statusCode, 400);

  // Staff can open the private document (audited); others cannot.
  const docRes = await api('GET', `/v1/admin/documents/${crDoc.id}`, reviewer, undefined, 200);
  assert.equal(docRes.headers['content-type'], 'application/pdf');
  assert.equal((await api('GET', `/v1/documents/${crDoc.id}`, await t.createUser({ role: 'partner' }))).statusCode, 404);
  assert.ok((await t.db.query(`SELECT 1 FROM audit_logs WHERE action = 'document.viewed' AND entity_id = $1`, [crDoc.id])).rowCount);

  await verifyEmail(owner, 'zak@example.com');
  await passManualChecks(reviewer, 'store', app.id);
  await api('POST', `/v1/admin/partners/${app.id}/decision`, reviewer, { status: 'approved' }, 200);
  const status = (await api('GET', '/v1/partner/application', owner, undefined, 200)).json();
  assert.equal(status.status, 'approved');
  assert.ok((await notificationsOf(owner.id)).some((n) => n.type === 'application_status' && n.data.status === 'approved'));
  const row = (await t.db.query('SELECT approved_by, approved_at FROM stores WHERE id = $1', [app.id])).rows[0];
  assert.equal(row.approved_by, reviewer.id);
  assert.ok(row.approved_at);

  // An approved application cannot be edited by the store.
  assert.equal((await api('PUT', '/v1/partner/application', owner, base)).statusCode, 409);
});

test('partner: the same IBAN on another account raises a risk flag that blocks approval until resolved', async () => {
  const first = await t.createUser({ role: 'partner', fullName: 'First Owner' });
  await applyAsStore(first, { iban: OTHER_IBAN });
  const reviewer = await staff(['partners:read', 'partners:review', 'verifications:review']);
  const second = await t.createUser({ role: 'partner', fullName: 'Second Owner' });
  const app = (await applyAsStore(second, { iban: OTHER_IBAN })).json();
  assert.ok((await notificationsOf(reviewer.id)).some((n) => n.type === 'admin_suspicious'));
  await verifyEmail(second, 'second@example.com');
  await passManualChecks(reviewer, 'store', app.id);
  await api('POST', `/v1/admin/partners/${app.id}/decision`, reviewer, { status: 'under_review' }, 200);
  const blocked = await api('POST', `/v1/admin/partners/${app.id}/decision`, reviewer, { status: 'approved' });
  assert.ok(blocked.json().error.details.blockers.includes('open risk flag: duplicate_iban'));
  const flag = (await api('GET', `/v1/admin/partners/${app.id}`, reviewer, undefined, 200)).json().risk_flags[0];
  await api('POST', `/v1/admin/risk-flags/${flag.id}/resolve`, reviewer, { note: 'Same owner group, confirmed by authorization letter.' }, 200);
  await api('POST', `/v1/admin/partners/${app.id}/decision`, reviewer, { status: 'approved' }, 200);
  // The same commercial registration cannot be registered twice.
  const cr = (await t.db.query('SELECT cr_number FROM stores WHERE id = $1', [app.id])).rows[0].cr_number;
  assert.equal((await applyAsStore(await t.createUser({ role: 'partner' }), { cr })).statusCode, 409);
});

// ------------------------------------------------------------------- orders

test('orders: paid order reaches the store, moves through every status, and the customer is notified at each step', async () => {
  const store = await approvedStoreWithProduct();
  const customer = await t.createUser({ fullName: 'Fahad Al Qahtani' });
  const manual = (await api('POST', '/v1/measurements/manual', customer, { thobe: { neck: 40, chest: 104, shoulderWidth: 47, sleeveLength: 62, thobeLength: 146 } }, 201)).json();
  const order = await t.createOrder(customer, { store: { id: store.storeId, products: [store.product.id] }, measurementProfileId: manual.id });
  assert.equal((await t.db.query('SELECT commission_bps FROM orders WHERE id = $1', [order.id])).rows[0].commission_bps, 1200);

  // Unpaid orders are invisible to the store.
  assert.equal((await api('GET', `/v1/partner/orders/${order.id}`, store.owner)).statusCode, 404);
  const s = (await api('POST', `/v1/orders/${order.id}/checkout`, customer, undefined, 200)).json();
  const chargeId = (await t.db.query('SELECT provider_payment_id FROM payments WHERE id = $1', [s.payment_id])).rows[0].provider_payment_id;
  t.tap.complete(chargeId);
  await api('GET', `/v1/payments/callback?tap_id=${chargeId}`, null, undefined, 303);
  assert.ok((await notificationsOf(store.owner.id)).some((n) => n.type === 'store_new_order'));
  assert.ok((await notificationsOf(customer.id)).some((n) => n.type === 'order_paid'));

  const view = (await api('GET', `/v1/partner/orders/${order.id}`, store.owner, undefined, 200)).json();
  assert.equal(view.customer.name, 'Fahad Al Qahtani');
  assert.equal(view.customer.phone, customer.phone);
  assert.equal(view.measurements.thobe.chest, 104);
  assert.equal(view.items[0].collar_type, 'Saudi');
  assert.equal(view.payment_status, 'paid');

  const move = (status, extra = {}) => api('POST', `/v1/partner/orders/${order.id}/status`, store.owner, { status, ...extra });
  assert.equal((await move('ready')).statusCode, 409, 'steps cannot be skipped');
  for (const st of ['confirmed', 'tailoring', 'quality_check', 'ready']) assert.equal((await move(st)).statusCode, 200);
  assert.equal((await move('shipping')).statusCode, 400, 'courier required');
  assert.equal((await move('shipping', { courier_name: 'SMSA', tracking_number: 'SM123' })).statusCode, 200);
  assert.equal((await move('delivered')).statusCode, 200);

  const types = (await notificationsOf(customer.id)).map((n) => n.type);
  for (const ty of ['order_confirmed', 'order_tailoring', 'order_ready', 'order_shipping', 'order_delivered']) assert.ok(types.includes(ty), ty);
  const mine = (await api('GET', `/v1/orders/${order.id}`, customer, undefined, 200)).json();
  assert.equal(mine.status, 'delivered');
  assert.equal(mine.tracking_number, 'SM123');
  assert.deepEqual(mine.history.map((h) => h.status), ['pending_payment', 'new', 'confirmed', 'tailoring', 'quality_check', 'ready', 'shipping', 'delivered']);

  // After delivery the store no longer sees contact details.
  const closed = (await api('GET', `/v1/partner/orders/${order.id}`, store.owner, undefined, 200)).json();
  assert.equal(closed.customer.name, 'Fahad');
  assert.match(closed.customer.phone, /\*\*\*\*\*/);
  assert.deepEqual(Object.keys(closed.delivery_address), ['city']);

  // Review → public rating.
  await api('POST', `/v1/orders/${order.id}/review`, customer, { rating: 5, comment: 'ممتاز' }, 201);
  assert.equal((await api('POST', `/v1/orders/${order.id}/review`, customer, { rating: 4 })).statusCode, 409);
  assert.equal((await api('GET', `/v1/catalog/stores/${store.storeId}`)).json().rating, 5);

  const dash = (await api('GET', '/v1/partner/dashboard', store.owner, undefined, 200)).json();
  assert.equal(dash.completed_orders, 1);
  assert.equal(dash.total_revenue_halalas, 26400); // 300.00 SAR - 12% commission
  assert.equal(dash.pending_payments_halalas, 26400);

  // Another store never sees this order.
  const other = await approvedStoreWithProduct();
  assert.equal((await api('GET', `/v1/partner/orders/${order.id}`, other.owner)).statusCode, 404);
  assert.equal((await api('POST', `/v1/partner/orders/${order.id}/status`, other.owner, { status: 'delivered' })).statusCode, 404);
});

test('orders: a store rejecting a paid order must give a reason and the customer is refunded automatically', async () => {
  const store = await approvedStoreWithProduct();
  const customer = await t.createUser({ fullName: 'Saad Al Dosari' });
  const order = await paidOrder(customer, store);
  assert.equal((await api('POST', `/v1/partner/orders/${order.id}/status`, store.owner, { status: 'rejected' })).statusCode, 400);
  await api('POST', `/v1/partner/orders/${order.id}/status`, store.owner, { status: 'rejected', reason: 'Fabric out of stock' }, 200);
  await t.app.drain();
  const refund = t.tap.state.calls.findLast((c) => c.path === '/refunds');
  assert.equal(refund.body.amount, 345);
  const o = (await t.db.query('SELECT status, rejection_reason FROM orders WHERE id = $1', [order.id])).rows[0];
  assert.equal(o.status, 'refunded');
  assert.equal(o.rejection_reason, 'Fabric out of stock');
  const types = (await notificationsOf(customer.id)).map((n) => n.type);
  assert.ok(types.includes('order_rejected'));
  assert.ok(types.includes('order_refunded'));
  const l = (await t.db.query(`SELECT COALESCE(sum(amount_halalas),0)::int AS s FROM ledger_entries WHERE order_id = $1`, [order.id])).rows[0].s;
  assert.equal(l, 0, 'ledger fully reversed');
});

test('orders: admin can cancel with refund; staff without customers:pii see masked phones', async () => {
  const store = await approvedStoreWithProduct();
  const customer = await t.createUser({ fullName: 'Majed Al Shehri' });
  const order = await paidOrder(customer, store);
  const viewer = await staff(['orders:read']);
  const detail = (await api('GET', `/v1/admin/orders/${order.id}`, viewer, undefined, 200)).json();
  assert.match(detail.customer.phone, /\*\*\*\*\*/);
  assert.equal(detail.payments, undefined, 'payments need payments:read');
  assert.equal(detail.payment_status, 'paid');
  assert.equal((await api('POST', `/v1/admin/orders/${order.id}/status`, viewer, { status: 'cancelled', reason: 'x reason' })).statusCode, 403);
  const manager = await staff(['orders:read', 'orders:manage', 'customers:pii']);
  assert.equal((await api('GET', `/v1/admin/orders/${order.id}`, manager)).json().customer.phone, customer.phone);
  await api('POST', `/v1/admin/orders/${order.id}/status`, manager, { status: 'cancelled', reason: 'Customer asked to cancel' }, 200);
  await t.app.drain();
  assert.equal((await t.db.query('SELECT status FROM orders WHERE id = $1', [order.id])).rows[0].status, 'refunded');
});

// ------------------------------------------------------------------- Al-Mufassal

async function approvedMufassal({ nationalId = '1000000008', freelance = `FL-${Date.now()}${Math.floor(Math.random() * 1000)}` } = {}) {
  const m = await t.createUser({ role: 'mufassal', fullName: 'Nasser Al Mutairi' });
  const fl = await upload(m, 'freelance_certificate');
  const id = await upload(m, 'national_id', JPEG);
  const app = await api('PUT', '/v1/mufassal/application', m, {
    national_id: nationalId, freelance_doc_number: freelance, freelance_doc_expiry: future(300),
    region: 'Riyadh Region', city: 'Riyadh', address: 'Al Malqa, Riyadh', iban: makeIban(), bank_name: 'Al Rajhi Bank', accept_terms: true,
    documents: { freelance_certificate: fl.id, national_id: id.id },
  });
  return { m, app };
}

test('Al-Mufassal: approval, nearby jobs without personal data, first accept wins, measurements and earnings', async () => {
  const bad = await t.createUser({ role: 'mufassal' });
  assert.equal((await api('PUT', '/v1/mufassal/application', bad, { national_id: '1000000001' })).statusCode, 400);

  const reviewer = await staff(['mufassal:read', 'mufassal:review', 'verifications:review', 'finance:read', 'finance:payout']);
  const { m, app } = await approvedMufassal();
  assert.equal(app.statusCode, 200, app.body);
  assert.equal(app.json().national_id, '******0008');
  // Not approved yet: cannot go online or see jobs.
  assert.equal((await api('POST', '/v1/mufassal/availability', m, { online: true, lat: 24.71, lng: 46.67 })).statusCode, 403);
  // The same national ID cannot register twice.
  assert.equal((await approvedMufassal()).app.statusCode, 409);

  await verifyEmail(m, 'nasser@example.com');
  await passManualChecks(reviewer, 'mufassal', m.id);
  await api('POST', `/v1/admin/mufassals/${m.id}/decision`, reviewer, { status: 'under_review' }, 200);
  await api('POST', `/v1/admin/mufassals/${m.id}/decision`, reviewer, { status: 'approved' }, 200);
  await api('POST', '/v1/mufassal/availability', m, { online: true, lat: 24.7136, lng: 46.6753 }, 200);

  const customer = await t.createUser({ fullName: 'Omar Al Ghamdi' });
  const address = await t.createAddress(customer, { lat: 24.72, lng: 46.68 });
  const req = (await api('POST', '/v1/measurements/home-requests', customer, { address_id: address.id, notes: 'Gate 2' }, 201)).json();
  assert.ok((await notificationsOf(m.id)).some((n) => n.type === 'mufassal_nearby'));

  const available = (await api('GET', '/v1/mufassal/jobs/available', m, undefined, 200)).json().jobs;
  const job = available.find((j) => j.id === req.id);
  assert.ok(job.distance_km < 2);
  assert.equal(job.customer, undefined);
  assert.equal(job.address, undefined, 'no street or phone before accepting');
  assert.equal(job.district, 'Al Olaya');

  const accepted = (await api('POST', `/v1/mufassal/jobs/${req.id}/accept`, m, {}, 200)).json();
  assert.equal(accepted.customer.phone, customer.phone);
  assert.equal(accepted.address.street, 'King Fahd Rd');
  // A second Al-Mufassal cannot take it.
  const second = await approvedMufassal({ nationalId: '2000000006' });
  await verifyEmail(second.m, 'second-m@example.com');
  await passManualChecks(reviewer, 'mufassal', second.m.id);
  await api('POST', `/v1/admin/mufassals/${second.m.id}/decision`, reviewer, { status: 'under_review' }, 200);
  await api('POST', `/v1/admin/mufassals/${second.m.id}/decision`, reviewer, { status: 'approved' }, 200);
  await api('POST', '/v1/mufassal/availability', second.m, { online: true, lat: 24.7136, lng: 46.6753 }, 200);
  assert.equal((await api('POST', `/v1/mufassal/jobs/${req.id}/accept`, second.m, {})).statusCode, 409);
  assert.equal((await api('GET', `/v1/mufassal/jobs/${req.id}`, second.m)).statusCode, 404);

  assert.equal((await api('POST', `/v1/mufassal/jobs/${req.id}/submit`, m, { thobe: { neck: 41, chest: 108, shoulderWidth: 48, sleeveLength: 63, thobeLength: 148 } })).statusCode, 409);
  for (const st of ['on_the_way', 'arrived', 'measurement_started', 'measurement_completed']) {
    await api('POST', `/v1/mufassal/jobs/${req.id}/status`, m, { status: st }, 200);
  }
  const done = (await api('POST', `/v1/mufassal/jobs/${req.id}/submit`, m, { thobe: { neck: 41, chest: 108, shoulderWidth: 48, sleeveLength: 63, thobeLength: 148 } }, 200)).json();
  const profiles = (await api('GET', '/v1/measurements', customer, undefined, 200)).json().profiles;
  assert.ok(profiles.some((p) => p.id === done.measurement_profile_id));
  const types = (await notificationsOf(customer.id)).map((n) => n.type);
  for (const ty of ['home_accepted', 'home_on_the_way', 'home_arrived', 'home_submitted']) assert.ok(types.includes(ty), ty);

  // After submission the Al-Mufassal no longer sees the customer's phone or address.
  const after = (await api('GET', `/v1/mufassal/jobs/${req.id}`, m, undefined, 200)).json();
  assert.equal(after.customer.phone, undefined);
  assert.equal(after.address, undefined);

  await api('POST', `/v1/measurements/home-requests/${req.id}/rate`, customer, { rating: 5 }, 200);
  const earnings = (await api('GET', '/v1/mufassal/earnings', m, undefined, 200)).json();
  assert.equal(earnings.due_halalas, 2200);
  assert.equal(earnings.completed_requests, 1);
  assert.equal((await api('POST', '/v1/admin/payouts', reviewer, { payee_type: 'mufassal', payee_id: m.id, amount_halalas: 5000, bank_reference: 'TRX-0001' })).statusCode, 400);
  await api('POST', '/v1/admin/payouts', reviewer, { payee_type: 'mufassal', payee_id: m.id, amount_halalas: 2200, bank_reference: 'TRX-0001' }, 201);
  assert.equal((await api('POST', '/v1/admin/payouts', reviewer, { payee_type: 'mufassal', payee_id: m.id, amount_halalas: 1, bank_reference: 'TRX-0001' })).statusCode, 400);
  assert.equal((await api('GET', '/v1/mufassal/earnings', m)).json().due_halalas, 0);
  assert.ok((await notificationsOf(m.id)).some((n) => n.type === 'mufassal_payout'));
  const home = (await api('GET', '/v1/mufassal/home', m, undefined, 200)).json();
  assert.equal(home.rating, 5);
});

test('Al-Mufassal: an expired freelance document stops work until renewed and re-verified', async () => {
  const { m } = await approvedMufassal({ nationalId: '1000000016' });
  const reviewer = await staff(['mufassal:read', 'mufassal:review', 'verifications:review']);
  await verifyEmail(m, 'expiring@example.com');
  await passManualChecks(reviewer, 'mufassal', m.id);
  await api('POST', `/v1/admin/mufassals/${m.id}/decision`, reviewer, { status: 'under_review' }, 200);
  await api('POST', `/v1/admin/mufassals/${m.id}/decision`, reviewer, { status: 'approved' }, 200);
  await t.db.query(`UPDATE mufassal_profiles SET freelance_doc_expiry = CURRENT_DATE - 1 WHERE user_id = $1`, [m.id]);
  assert.equal((await api('GET', '/v1/mufassal/jobs/available', m)).statusCode, 403, 'blocked as soon as it expires');
  const r = await t.app.verification.expireDocuments();
  assert.ok(r.mufassals >= 1);
  const p = (await t.db.query('SELECT status, online FROM mufassal_profiles WHERE user_id = $1', [m.id])).rows[0];
  assert.equal(p.status, 'documents_required');
  assert.equal(p.online, false);
  const check = (await t.db.query(`SELECT status FROM verification_checks WHERE subject_id = $1 AND check_type = 'freelance_document'`, [m.id])).rows[0];
  assert.equal(check.status, 'pending', 'the renewed document must be verified again');
});

// ------------------------------------------------------------------- SUNMI V2

test('SUNMI V2: pairing code, new-order feed, masked phone, status updates, receipts with ZATCA QR, revoke', async () => {
  const store = await approvedStoreWithProduct();
  const { rows } = await t.db.query('SELECT 1');
  void rows;
  const pc = (await api('POST', '/v1/partner/devices/pairing-code', store.owner, {}, 200)).json();
  assert.equal((await api('POST', '/v1/devices/pair', null, { code: 'WRONG123', serial: 'V2-0001', model: 'SUNMI V2' })).statusCode, 401);
  const paired = (await api('POST', '/v1/devices/pair', null, { code: pc.code, serial: 'V2-0001', model: 'SUNMI V2' }, 201)).json();
  assert.equal((await api('POST', '/v1/devices/pair', null, { code: pc.code, serial: 'V2-0002', model: 'SUNMI V2' })).statusCode, 401, 'codes are single-use');
  const dev = { authorization: `Device ${paired.device_token}` };
  assert.equal((await api('GET', '/v1/device/me', dev, undefined, 200)).json().store.id, store.storeId);

  const customer = await t.createUser({ fullName: 'Turki Al Zahrani' });
  const order = await paidOrder(customer, store);
  const feed = (await api('GET', '/v1/device/feed?after=0', dev, undefined, 200)).json();
  assert.ok(feed.events.some((e) => e.order_id === order.id && e.status === 'new'));
  const empty = (await api('GET', `/v1/device/feed?after=${feed.next_after}`, dev, undefined, 200)).json();
  assert.equal(empty.events.length, 0);

  const d = (await api('GET', `/v1/device/orders/${order.id}`, dev, undefined, 200)).json();
  assert.equal(d.customer.name, 'Turki Al Zahrani');
  assert.match(d.customer.phone, /\*\*\*\*\*/, 'shared device shows a masked phone');
  await api('POST', `/v1/device/orders/${order.id}/status`, dev, { status: 'confirmed' }, 200);
  assert.ok((await notificationsOf(customer.id)).some((n) => n.type === 'order_confirmed'));
  assert.equal((await t.db.query(`SELECT actor_kind FROM order_status_history WHERE order_id = $1 AND to_status = 'confirmed'`, [order.id])).rows[0].actor_kind, 'device');

  const storeCopy = (await api('GET', `/v1/device/orders/${order.id}/receipt?type=store`, dev, undefined, 200)).json();
  assert.equal(storeCopy.width_chars, 32);
  assert.ok(storeCopy.plain_text.includes('Classic white thobe'));
  assert.ok(storeCopy.lines.every((l) => l.text.length <= 40));
  const receipt = (await api('GET', `/v1/device/orders/${order.id}/receipt?type=customer`, dev, undefined, 200)).json();
  assert.equal(receipt.tax_invoice, true);
  const tlv = Buffer.from(receipt.qr, 'base64');
  assert.equal(tlv[0], 1);
  assert.equal(tlv.subarray(2, 2 + tlv[1]).toString('utf8'), 'Al Asil Tailoring Est.');
  assert.ok(tlv.toString('utf8').includes('300000000000003'));
  assert.ok(tlv.toString('utf8').includes('345.00'));
  assert.ok(tlv.toString('utf8').includes('45.00'));

  // Another store's order is invisible to this device; revoking cuts it off.
  const other = await approvedStoreWithProduct();
  const otherOrder = await paidOrder(customer, other);
  assert.equal((await api('GET', `/v1/device/orders/${otherOrder.id}`, dev)).statusCode, 404);
  const list = (await api('GET', '/v1/partner/devices', store.owner, undefined, 200)).json().devices;
  await api('DELETE', `/v1/partner/devices/${list[0].id}`, store.owner, undefined, 200);
  assert.equal((await api('GET', '/v1/device/me', dev)).statusCode, 401);
});

// ------------------------------------------------------------------- Super Admin

test('Super Admin: creates staff with chosen permissions; staff never get owner powers; settings and audit', async () => {
  const owner = await t.createUser({ role: 'super_admin', fullName: 'FASILY Owner' });
  const res = await api('POST', '/v1/admin/staff', owner, { phone: '0567777777', full_name: 'Finance Officer', permissions: ['finance:read', 'payments:read'] }, 201);
  assert.deepEqual(res.json().permissions, ['finance:read', 'payments:read']);
  assert.equal((await api('POST', '/v1/admin/staff', owner, { phone: '0567777778', full_name: 'Bad Perms', permissions: ['everything'] })).statusCode, 400);

  const login = await signInWithOtp('0567777777');
  const auth = { authorization: `Bearer ${login.access_token}` };
  assert.equal((await api('GET', '/v1/admin/finance/summary', auth)).statusCode, 200);
  assert.equal((await api('GET', '/v1/admin/partners', auth)).statusCode, 403);
  assert.equal((await api('GET', '/v1/admin/staff', auth)).statusCode, 403);
  assert.equal((await api('PUT', '/v1/admin/settings', auth, { commission_bps: 0 })).statusCode, 403);
  assert.equal((await api('POST', '/v1/admin/staff', auth, { phone: '0567777779', full_name: 'Sneaky Staff', permissions: [] })).statusCode, 403);

  // Commission change applies to new orders only (snapshotted per order).
  await api('PUT', '/v1/admin/settings', owner, { commission_bps: 1000 }, 200);
  const store = await approvedStoreWithProduct();
  const customer = await t.createUser();
  const order = await paidOrder(customer, store);
  assert.equal((await t.db.query('SELECT commission_bps FROM orders WHERE id = $1', [order.id])).rows[0].commission_bps, 1000);
  const commission = (await t.db.query(`SELECT amount_halalas FROM ledger_entries WHERE order_id = $1 AND account = 'platform_commission'`, [order.id])).rows[0].amount_halalas;
  assert.equal(commission, 3000);
  await api('PUT', '/v1/admin/settings', owner, { commission_bps: 1200 }, 200);

  const staffId = res.json().id;
  await api('PATCH', `/v1/admin/staff/${staffId}`, owner, { permissions: ['finance:read'] }, 200);
  await api('POST', `/v1/admin/staff/${staffId}/suspend`, owner, {}, 200);
  assert.equal((await api('GET', '/v1/admin/finance/summary', auth)).statusCode, 401);

  const logs = (await api('GET', '/v1/admin/audit-logs?action=settings.changed', owner, undefined, 200)).json().logs;
  assert.ok(logs.length >= 2);
  const overview = (await api('GET', '/v1/admin/overview', owner, undefined, 200)).json();
  assert.ok(overview.total_orders >= 1);
  assert.ok(overview.total_stores >= 1);
});

// ------------------------------------------------------------------- support

test('support: a customer complaint reaches staff with support permission; replies are threaded', async () => {
  const customer = await t.createUser();
  const store = await approvedStoreWithProduct();
  const order = await paidOrder(customer, store);
  const agent = await staff(['support:read', 'support:manage']);
  const ticket = (await api('POST', '/v1/support/tickets', customer, { category: 'complaint', subject: 'Late delivery', message: 'My thobe is late', order_id: order.id }, 201)).json();
  assert.ok((await notificationsOf(agent.id)).some((n) => n.type === 'admin_new_complaint'));
  const stranger = await t.createUser();
  assert.equal((await api('GET', `/v1/support/tickets/${ticket.id}`, stranger)).statusCode, 404);
  assert.equal((await api('POST', '/v1/support/tickets', stranger, { category: 'complaint', subject: 'Not mine', message: 'someone else order', order_id: order.id })).statusCode, 400);
  await api('POST', `/v1/admin/support/tickets/${ticket.id}/reply`, agent, { body: 'نعتذر، سيتم التواصل مع المتجر' }, 200);
  const mine = (await api('GET', `/v1/support/tickets/${ticket.id}`, customer, undefined, 200)).json();
  assert.equal(mine.status, 'waiting_customer');
  assert.equal(mine.messages.length, 2);
  assert.equal(mine.messages[1].from_staff, true);
  assert.equal(mine.messages[1].author_id, undefined, 'staff identity is not exposed');
});
