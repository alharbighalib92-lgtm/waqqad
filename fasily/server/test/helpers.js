// Test harness: a real PostgreSQL database plus in-memory fakes of the Tap, Moyasar and
// Bodygram APIs that answer with the response shapes from their documentation.
import { randomUUID, randomBytes } from 'node:crypto';
import { tapHashString } from '../src/integrations/tap.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSigner } from 'fast-jwt';
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db/pool.js';
import { migrate } from '../src/db/migrate.js';
import { buildApp } from '../src/app.js';

export const ENV = {
  NODE_ENV: 'test',
  PUBLIC_API_URL: 'https://api.fasily.test',
  APP_RETURN_URL: 'https://app.fasily.test/payment-result',
  DATABASE_URL: process.env.TEST_DATABASE_URL || 'postgres://fasily:fasily@localhost:5432/fasily_test',
  JWT_SECRET: 'test-secret-test-secret-test-secret-123',
  PAYMENT_PROVIDER: 'tap',
  TAP_SECRET_KEY: 'sk_test_fakeTapSecret',
  TAP_PUBLIC_KEY: 'pk_test_fakeTapPublic',
  MOYASAR_SECRET_KEY: 'sk_test_secret',
  MOYASAR_PUBLISHABLE_KEY: 'pk_test_publishable',
  MOYASAR_WEBHOOK_SECRET: 'webhook-secret-1234567890',
  APPLE_PAY_DOMAIN: 'app.fasily.test',
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64'),
  STORAGE_DIR: join(tmpdir(), `fasily-test-storage-${process.pid}`),
  EMAIL_VERIFY_URL: 'https://app.fasily.test/verify-email',
  BODYGRAM_ORG_ID: 'org_test123',
  BODYGRAM_API_KEY: 'bg_key_secret',
};

const json = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export function createFakeMoyasar() {
  const state = { intents: new Map(), payments: new Map(), calls: [], verified: [] };

  const paymentFrom = (intent, { status = 'paid', type = 'creditcard', amount, metadata } = {}) => {
    const p = {
      id: randomUUID(),
      status,
      amount: amount ?? intent.amount,
      fee: 0,
      currency: intent.currency,
      refunded: 0,
      captured: 0,
      description: intent.description,
      callback_url: intent.callback_url,
      metadata: metadata ?? intent.metadata,
      source: type === 'stcpay'
        ? { type: 'stcpay', mobile: '0512345678', reference_number: '1017224325884', message: status === 'paid' ? 'Paid' : 'Insufficient Balance.' }
        : { type, company: type === 'applepay' ? 'mada' : 'visa', number: 'XXXX-XXXX-XXXX-1111', message: status === 'failed' ? 'DECLINED' : 'APPROVED' },
    };
    state.payments.set(p.id, p);
    return p;
  };

  const handle = async (url, init) => {
    const path = url.pathname.replace(/^\/v1/, '');
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    state.calls.push({ method, path, body, auth: init.headers?.Authorization });

    if (path === '/applepay/initiate') {
      return json(200, { merchantSessionIdentifier: 'SSH_TEST', domainName: body.domain_name, displayName: body.display_name, nonce: 'abc', signature: 'sig' });
    }
    const expectedAuth = `Basic ${Buffer.from(`${ENV.MOYASAR_SECRET_KEY}:`).toString('base64')}`;
    if (init.headers?.Authorization !== expectedAuth) return json(401, { type: 'authentication_error', message: 'Invalid authorization credentials', errors: null });

    let m;
    if (method === 'POST' && path === '/payment_intents') {
      const intent = {
        id: randomUUID(),
        amount: body.amount,
        currency: body.currency,
        description: body.description,
        callback_url: body.callback_url,
        status: 'created',
        client_secret: `pi_secret_${randomUUID().replace(/-/g, '')}`,
        expires_at: new Date(Date.now() + 3600_000).toISOString(),
        metadata: body.metadata,
      };
      state.intents.set(intent.id, intent);
      return json(201, intent);
    }
    if ((m = path.match(/^\/payment_intents\/([^/]+)\/cancel$/)) && method === 'POST') {
      const i = state.intents.get(m[1]);
      if (!i) return json(404, { type: 'record_not_found' });
      i.status = 'canceled';
      return json(200, i);
    }
    if ((m = path.match(/^\/payments\/([^/]+)$/)) && method === 'GET') {
      const p = state.payments.get(m[1]);
      return p ? json(200, p) : json(404, { type: 'record_not_found', message: 'The Payment record you were looking for was not found', errors: null });
    }
    if ((m = path.match(/^\/payments\/([^/]+)\/refund$/)) && method === 'POST') {
      const p = state.payments.get(m[1]);
      const amount = body?.amount ?? p.amount - p.refunded;
      if (p.refunded + amount > p.amount) return json(400, { type: 'invalid_request_error', message: 'Refund exceeds amount' });
      p.refunded += amount;
      p.status = 'refunded';
      return json(200, p);
    }
    if ((m = path.match(/^\/payments\/([^/]+)\/void$/)) && method === 'POST') {
      const p = state.payments.get(m[1]);
      p.status = 'voided';
      return json(200, p);
    }
    if ((m = path.match(/^\/webhooks\/([^/]+)\/verify$/)) && method === 'POST') {
      state.verified.push({ id: m[1], code: body.code });
      return json(200, { id: m[1], verified: true });
    }
    return json(404, { type: 'record_not_found' });
  };

  // Simulates the customer's device fulfilling an intent with Moyasar.
  const fulfil = (intentId, opts) => {
    const intent = state.intents.get(intentId);
    intent.status = 'fulfilled';
    return paymentFrom(intent, opts);
  };

  return { state, handle, fulfil, paymentFrom };
}

// Fake Tap API (https://api.tap.company/v2): charges, refunds and Apple Pay tokens.
export function createFakeTap() {
  const state = { charges: new Map(), refunds: new Map(), tokens: [], calls: [], idempotent: new Map(), refundFails: false };
  const tid = (prefix) => `${prefix}_TS${randomBytes(9).toString('hex')}`;

  const charge = (body) => {
    const direct = body.source.id.startsWith('tok_');
    const c = {
      id: tid('chg'),
      object: 'charge',
      live_mode: false,
      status: direct ? 'CAPTURED' : 'INITIATED',
      amount: body.amount,
      currency: body.currency,
      description: body.description,
      metadata: body.metadata,
      reference: { ...body.reference, gateway: '', payment: '' },
      transaction: { created: String(Date.now()), url: direct ? undefined : 'https://checkout.payments.tap.company/?mode=page&token=abc' },
      response: { code: direct ? '000' : '100', message: direct ? 'Captured' : 'Initiated' },
      source: { id: body.source.id, payment_method: direct ? 'APPLE_PAY' : undefined },
      customer: body.customer,
      post: body.post,
      redirect: body.redirect,
    };
    state.charges.set(c.id, c);
    return c;
  };

  // Simulates the customer finishing the hosted page.
  const complete = (chargeId, { status = 'CAPTURED', method = 'MADA', amount } = {}) => {
    const c = state.charges.get(chargeId);
    c.status = status;
    if (amount !== undefined) c.amount = amount;
    c.source.payment_method = method;
    c.card = { brand: method === 'MADA' ? 'MADA' : 'VISA', last_four: '1111' };
    c.reference.payment = String(Date.now());
    c.response = { code: status === 'CAPTURED' ? '000' : '507', message: status === 'CAPTURED' ? 'Captured' : 'Declined' };
    return c;
  };

  const sign = (obj, key = ENV.TAP_SECRET_KEY) => tapHashString(obj, key);

  const handle = async (url, init) => {
    const path = url.pathname.replace(/^\/v2/, '');
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    state.calls.push({ method, path, body });
    if (init.headers?.Authorization !== `Bearer ${ENV.TAP_SECRET_KEY}`) {
      return json(401, { errors: [{ code: '2104', description: 'Invalid API Key' }] });
    }
    if (method === 'POST' && path === '/charges') {
      const key = body.reference?.idempotent;
      if (key && state.idempotent.has(key)) return json(200, state.charges.get(state.idempotent.get(key)));
      if (!body.amount || !body.currency || !body.customer?.first_name || !body.source?.id || !body.redirect?.url) {
        return json(400, { errors: [{ code: '1108', description: 'Missing required fields' }] });
      }
      const c = charge(body);
      if (key) state.idempotent.set(key, c.id);
      return json(200, c);
    }
    let m = path.match(/^\/charges\/([^/]+)$/);
    if (m && method === 'GET') {
      const c = state.charges.get(decodeURIComponent(m[1]));
      return c ? json(200, c) : json(404, { errors: [{ code: '1141', description: 'Charge not found' }] });
    }
    if (method === 'POST' && path === '/refunds') {
      const c = state.charges.get(body.charge_id);
      if (!c || c.status !== 'CAPTURED') return json(400, { errors: [{ code: '2201', description: 'Charge not refundable' }] });
      if (state.refundFails) return json(400, { errors: [{ code: '2202', description: 'Refund declined' }] });
      const r = { id: tid('re'), object: 'refund', live_mode: false, status: 'REFUNDED', charge_id: c.id, amount: body.amount, currency: body.currency, reason: body.reason, reference: { ...body.reference, gateway: '', payment: '' }, transaction: { created: String(Date.now()) } };
      state.refunds.set(r.id, r);
      return json(200, r);
    }
    if (method === 'POST' && path === '/tokens') {
      state.tokens.push(body);
      if (body.type !== 'applepay' || !body.token_data?.data) return json(400, { errors: [{ code: '1126', description: 'Invalid token' }] });
      return json(200, { id: tid('tok'), object: 'token', type: 'CARD', card: { brand: 'MADA', last_four: '4242' } });
    }
    return json(404, { errors: [{ code: '404', description: 'Not found' }] });
  };

  return { state, handle, complete, sign };
}

export function createFakeBodygram() {
  const state = { scans: new Map(), tokens: [], calls: [], deleted: [], nextStatus: 'success' };
  const measurements = [
    { name: 'neckGirth', unit: 'mm', value: 382 },
    { name: 'neckBaseGirth', unit: 'mm', value: 421 },
    { name: 'bustGirth', unit: 'mm', value: 1012 },
    { name: 'waistGirth', unit: 'mm', value: 905 },
    { name: 'hipGirth', unit: 'mm', value: 1003 },
    { name: 'acrossBackShoulderWidth', unit: 'mm', value: 448 },
    { name: 'outerArmLengthR', unit: 'mm', value: 603 },
    { name: 'wristGirthR', unit: 'mm', value: 171 },
    { name: 'backNeckPointToGroundContoured', unit: 'mm', value: 1497 },
  ];
  const makeEntry = (input, customScanId) => {
    const id = `scan_test${randomUUID().slice(0, 8)}`;
    const ok = state.nextStatus === 'success';
    const photo = Boolean(input.photoScan);
    const entry = ok
      ? {
          id, status: 'success', customScanId, input,
          measurements,
          avatar: { data: Buffer.from('v 0 0 0\nv 1 0 0\nf 1 2 1\n').toString('base64'), format: 'obj', type: 'highResolution' },
          bodyComposition: photo ? { bodyFatPercentage: { unit: 'percent', value: 21.4 } } : null,
          posture: photo ? { front: { angles: [], lines: [] }, right: { angles: [], lines: [] } } : null,
        }
      : { id, status: 'failure', customScanId, input, measurements: null, avatar: null, bodyComposition: null, posture: null, error: { code: 'rightPhotoFacingWrongDirection' } };
    state.scans.set(id, entry);
    return entry;
  };

  const handle = async (url, init) => {
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    state.calls.push({ method, path: url.pathname, search: url.search, body, auth: init.headers?.Authorization });
    if (init.headers?.Authorization !== ENV.BODYGRAM_API_KEY) return json(401, { message: 'Unauthorized' });
    const prefix = `/api/orgs/${ENV.BODYGRAM_ORG_ID}`;
    if (!url.pathname.startsWith(prefix)) return json(404, { message: 'Unknown org' });
    const path = url.pathname.slice(prefix.length);
    let m;
    if (method === 'POST' && path === '/scans') {
      const { customScanId, ...input } = body;
      return json(200, { entry: makeEntry(input, customScanId) });
    }
    if (method === 'POST' && path === '/scan-tokens') {
      const token = `eyJ.${randomUUID()}`;
      state.tokens.push({ token, ...body });
      return json(200, { token, expiresAt: Math.floor(Date.now() / 1000) + (body.lifetime ?? 31536000) });
    }
    if (method === 'GET' && path === '/scans') {
      const cid = url.searchParams.get('customScanId');
      const results = [...state.scans.values()].filter((s) => !cid || s.customScanId === cid).map((s) => ({ id: s.id, status: s.status, customScanId: s.customScanId }));
      return json(200, { results, nextOffsetId: null });
    }
    if ((m = path.match(/^\/scans\/([^/]+)$/))) {
      const s = state.scans.get(decodeURIComponent(m[1]));
      if (!s) return json(404, { message: 'Not found' });
      if (method === 'DELETE') {
        state.scans.delete(s.id);
        state.deleted.push(s.id);
        return json(200, { id: s.id });
      }
      return json(200, { entry: s });
    }
    return json(404, { message: 'Not found' });
  };

  // Simulates a scan finished in the hosted Bodygram Scanner with a given token.
  const scanWithToken = (customScanId) =>
    makeEntry({ photoScan: { age: 30, gender: 'male', height: 1750, weight: 78000, frontPhoto: null, rightPhoto: null } }, customScanId);

  return { state, handle, scanWithToken };
}

export async function setup({ env = {} } = {}) {
  const config = loadConfig({ ...ENV, ...env });
  const db = createPool(config);
  await db.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await migrate(db);

  const moyasar = createFakeMoyasar();
  const tap = createFakeTap();
  const bodygram = createFakeBodygram();
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.hostname === 'api.tap.company') return tap.handle(url, init);
    if (url.hostname === 'api.moyasar.com') return moyasar.handle(url, init);
    if (url.hostname === 'platform.bodygram.com') return bodygram.handle(url, init);
    throw new Error(`Unexpected outbound request to ${url.hostname}`);
  };
  // Captured SMS / email instead of real delivery.
  const outbox = { sms: [], email: [] };
  const sms = { name: 'test', async send(phone, text) { outbox.sms.push({ phone, text, code: /(\d{6})/.exec(text)?.[1] }); } };
  const mailer = { async send(m) { outbox.email.push({ ...m, token: /token=([^\s]+)/.exec(m.text)?.[1] }); } };
  const app = await buildApp({ config, db, fetchImpl, logger: process.env.TEST_LOG ? { level: 'error' } : false, overrides: { sms, mailer } });

  const sign = createSigner({ key: ENV.JWT_SECRET, iss: 'fasily-auth', aud: 'fasily-api', expiresIn: 3600_000 });
  const randomPhone = () => `05${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`;

  // A user with a live session (as if they had signed in with OTP).
  async function createUser({ role = 'customer', status = 'active', verified = true, permissions = [], fullName = 'Test User', phone } = {}) {
    const { rows } = await db.query(
      `INSERT INTO users (role, status, full_name, phone, phone_verified_at, permissions) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, phone`,
      [role, status, fullName, phone ?? randomPhone(), verified ? new Date() : null, permissions],
    );
    const id = rows[0].id;
    const sid = (await db.query(
      `INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day') RETURNING id`,
      [id, randomUUID()],
    )).rows[0].id;
    const token = sign({ sub: id, sid });
    return { id, sid, phone: rows[0].phone, token, auth: { authorization: `Bearer ${token}` } };
  }

  async function createAddress(customer, { city = 'Riyadh', lat = 24.7136, lng = 46.6753 } = {}) {
    const res = await app.inject({ method: 'POST', url: '/v1/me/addresses', headers: customer.auth, payload: { city, district: 'Al Olaya', street: 'King Fahd Rd', building_no: '1234', postal_code: '12211', lat, lng } });
    if (res.statusCode !== 201) throw new Error(`address failed: ${res.body}`);
    return res.json();
  }

  async function createStore({ status = 'approved', prices = [25000], vatNumber = null } = {}) {
    const owner = await createUser({ role: 'partner', fullName: 'Store Owner' });
    const { rows } = await db.query(
      `INSERT INTO stores (owner_user_id, name, status, city, vat_number) VALUES ($1, 'Test Store', $2, 'Riyadh', $3) RETURNING id`,
      [owner.id, status, vatNumber],
    );
    const products = [];
    for (const price of prices) {
      const p = await db.query(`INSERT INTO products (store_id, name, price_halalas) VALUES ($1, 'Thobe', $2) RETURNING id`, [rows[0].id, price]);
      products.push(p.rows[0].id);
    }
    return { id: rows[0].id, products, owner };
  }

  async function createOrder(customer, { quantity = 1, store, measurementProfileId } = {}) {
    const s = store ?? (await createStore());
    const address = customer.address ?? (customer.address = await createAddress(customer));
    const res = await app.inject({
      method: 'POST', url: '/v1/orders', headers: customer.auth,
      payload: { store_id: s.id, address_id: address.id, items: [{ product_id: s.products[0], quantity }], ...(measurementProfileId ? { measurement_profile_id: measurementProfileId } : {}) },
    });
    if (res.statusCode !== 201) throw new Error(`order failed: ${res.body}`);
    return res.json();
  }

  async function teardown() {
    await app.close();
    await db.end();
  }

  return { app, db, config, moyasar, tap, bodygram, outbox, createUser, createAddress, createStore, createOrder, teardown };
}
