import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ENV } from './helpers.js';
import { deriveThobeSizes, normalizeJpegBase64 } from '../src/integrations/bodygram.js';

let t;
before(async () => { t = await setup(); });
after(async () => { await t.teardown(); });

// Minimal JPEG header bytes (FF D8 FF E0) as base64.
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]).toString('base64');
const stats = { age: 30, gender: 'male', height_cm: 175, weight_kg: 78.5 };

test('stats-only scan: converts cm/kg to mm/g, sends the raw API key, stores thobe sizes', async () => {
  const c = await t.createUser();
  const res = await t.app.inject({ method: 'POST', url: '/v1/measurements/scans', headers: c.auth, payload: { ...stats, label: 'Me' } });
  assert.equal(res.statusCode, 201, res.body);
  const { profile } = res.json();
  assert.equal(profile.source, 'bodygram_stats');
  assert.equal(profile.status, 'success');
  assert.equal(profile.thobe.unit, 'cm');
  assert.equal(profile.thobe.chest, 101.2);
  assert.equal(profile.thobe.collar, 42.1);
  assert.equal(profile.thobe.thobeLength, 149.7);
  assert.equal(profile.body_composition, null);
  assert.equal(profile.has_avatar, true);

  const call = t.bodygram.state.calls.find((x) => x.method === 'POST' && x.path.endsWith('/scans') && x.body.customScanId === profile.id);
  assert.equal(call.path, `/api/orgs/${ENV.BODYGRAM_ORG_ID}/scans`);
  assert.equal(call.auth, ENV.BODYGRAM_API_KEY);
  assert.deepEqual(call.body.statsEstimations, { age: 30, gender: 'male', height: 1750, weight: 78500 });
});

test('photo scan: strips the data URL prefix, returns body composition and posture; photos are not stored', async () => {
  const c = await t.createUser();
  const res = await t.app.inject({
    method: 'POST', url: '/v1/measurements/scans', headers: c.auth,
    payload: { ...stats, front_photo: `data:image/jpeg;base64,${JPEG}`, right_photo: JPEG },
  });
  assert.equal(res.statusCode, 201, res.body);
  const { profile } = res.json();
  assert.equal(profile.source, 'bodygram_photo');
  assert.ok(profile.body_composition);
  assert.ok(profile.posture);
  const call = t.bodygram.state.calls.find((x) => x.body?.customScanId === profile.id);
  assert.equal(call.body.photoScan.frontPhoto, JPEG);
  const row = (await t.db.query('SELECT row_to_json(m)::text AS j FROM measurement_profiles m WHERE id = $1', [profile.id])).rows[0];
  assert.ok(!row.j.includes(JPEG), 'photos must not be stored');
});

test('photo scan rejects non-JPEG input and a missing second photo before calling Bodygram', async () => {
  const c = await t.createUser();
  const before = t.bodygram.state.calls.length;
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64');
  const r1 = await t.app.inject({ method: 'POST', url: '/v1/measurements/scans', headers: c.auth, payload: { ...stats, front_photo: png, right_photo: JPEG } });
  assert.equal(r1.statusCode, 400);
  const r2 = await t.app.inject({ method: 'POST', url: '/v1/measurements/scans', headers: c.auth, payload: { ...stats, front_photo: JPEG } });
  assert.equal(r2.statusCode, 400);
  const r3 = await t.app.inject({ method: 'POST', url: '/v1/measurements/scans', headers: c.auth, payload: { ...stats, height_cm: 17.5 } });
  assert.equal(r3.statusCode, 400, 'height in metres/wrong units is rejected');
  assert.equal(t.bodygram.state.calls.length, before);
});

test('a failed scan (HTTP 200, status failure) is stored with its error code and returns 422', async () => {
  const c = await t.createUser();
  t.bodygram.state.nextStatus = 'failure';
  try {
    const res = await t.app.inject({ method: 'POST', url: '/v1/measurements/scans', headers: c.auth, payload: { ...stats, front_photo: JPEG, right_photo: JPEG } });
    assert.equal(res.statusCode, 422);
    assert.equal(res.json().profile.error_code, 'rightPhotoFacingWrongDirection');
    assert.equal(res.json().profile.measurements, null);
  } finally {
    t.bodygram.state.nextStatus = 'success';
  }
});

test('hosted scanner: session issues a scoped token and a www scanner URL; completion is bound to the session', async () => {
  const c = await t.createUser();
  const res = await t.app.inject({ method: 'POST', url: '/v1/measurements/scan-sessions', headers: c.auth, payload: { locale: 'ar', prefill: stats } });
  assert.equal(res.statusCode, 200, res.body);
  const s = res.json();
  const url = new URL(s.scanner_url);
  assert.equal(url.origin, 'https://www.platform.bodygram.com');
  assert.equal(url.pathname, `/ar/${ENV.BODYGRAM_ORG_ID}/scan`);
  assert.equal(url.searchParams.get('scanflow-v2'), 'true');
  assert.equal(url.searchParams.get('height'), '175');
  assert.equal(url.searchParams.get('gender'), 'male');
  assert.equal(s.scanner_origin, 'https://www.platform.bodygram.com');
  assert.ok(!s.scanner_url.includes(ENV.BODYGRAM_API_KEY));

  const tok = t.bodygram.state.tokens.at(-1);
  assert.deepEqual(tok.scope, ['api.platform.bodygram.com/scans:create']);
  assert.equal(tok.customScanId, s.session_id);
  assert.equal(tok.lifetime, 3600);

  // A scan made with someone else's token cannot be claimed.
  const foreign = t.bodygram.scanWithToken('another-session');
  const steal = await t.app.inject({ method: 'POST', url: `/v1/measurements/scan-sessions/${s.session_id}/complete`, headers: c.auth, payload: { scan_id: foreign.id } });
  assert.equal(steal.statusCode, 403);

  // Another customer cannot complete this session.
  const mine = t.bodygram.scanWithToken(s.session_id);
  const other = await t.createUser();
  const r0 = await t.app.inject({ method: 'POST', url: `/v1/measurements/scan-sessions/${s.session_id}/complete`, headers: other.auth, payload: { scan_id: mine.id } });
  assert.equal(r0.statusCode, 404);

  const done = await t.app.inject({ method: 'POST', url: `/v1/measurements/scan-sessions/${s.session_id}/complete`, headers: c.auth, payload: { scan_id: mine.id } });
  assert.equal(done.statusCode, 200, done.body);
  assert.equal(done.json().profile.source, 'bodygram_scanner');
  assert.deepEqual(done.json().profile.input, { age: 30, gender: 'male', height_mm: 1750, weight_g: 78000 });

  // Retrying with the same scan is idempotent; a different scan is refused.
  const again = await t.app.inject({ method: 'POST', url: `/v1/measurements/scan-sessions/${s.session_id}/complete`, headers: c.auth, payload: { scan_id: mine.id } });
  assert.equal(again.json().profile.id, done.json().profile.id);
  const second = t.bodygram.scanWithToken(s.session_id);
  const reuse = await t.app.inject({ method: 'POST', url: `/v1/measurements/scan-sessions/${s.session_id}/complete`, headers: c.auth, payload: { scan_id: second.id } });
  assert.equal(reuse.statusCode, 409);
});

test('avatar is served as .obj to the owner only; profiles are private', async () => {
  const c = await t.createUser();
  const { profile } = (await t.app.inject({ method: 'POST', url: '/v1/measurements/scans', headers: c.auth, payload: stats })).json();
  const res = await t.app.inject({ method: 'GET', url: `/v1/measurements/${profile.id}/avatar.obj`, headers: c.auth });
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /model\/obj/);
  assert.match(res.body, /^v 0 0 0/);

  const other = await t.createUser();
  assert.equal((await t.app.inject({ method: 'GET', url: `/v1/measurements/${profile.id}`, headers: other.auth })).statusCode, 404);
  assert.equal((await t.app.inject({ method: 'GET', url: `/v1/measurements/${profile.id}/avatar.obj`, headers: other.auth })).statusCode, 404);
  const list = (await t.app.inject({ method: 'GET', url: '/v1/measurements', headers: other.auth })).json();
  assert.equal(list.profiles.length, 0);
});

test('deleting measurements erases them here and at Bodygram, unless an active order uses them', async () => {
  const c = await t.createUser();
  const { profile } = (await t.app.inject({ method: 'POST', url: '/v1/measurements/scans', headers: c.auth, payload: stats })).json();
  const store = await t.createStore();
  const address = await t.createAddress(c);
  const order = await t.app.inject({ method: 'POST', url: '/v1/orders', headers: c.auth, payload: { store_id: store.id, address_id: address.id, measurement_profile_id: profile.id, items: [{ product_id: store.products[0], quantity: 1 }] } });
  assert.equal(order.statusCode, 201, order.body);

  const blocked = await t.app.inject({ method: 'DELETE', url: `/v1/measurements/${profile.id}`, headers: c.auth });
  assert.equal(blocked.statusCode, 409);

  await t.db.query(`UPDATE orders SET status = 'cancelled' WHERE id = $1`, [order.json().id]);
  const del = await t.app.inject({ method: 'DELETE', url: `/v1/measurements/${profile.id}`, headers: c.auth });
  assert.equal(del.statusCode, 204);
  const scanId = (await t.db.query('SELECT bodygram_scan_id, measurements, deleted_at FROM measurement_profiles WHERE id = $1', [profile.id])).rows[0];
  assert.ok(t.bodygram.state.deleted.includes(scanId.bodygram_scan_id));
  assert.equal(scanId.measurements, null);
  assert.ok(scanId.deleted_at);
  assert.equal((await t.app.inject({ method: 'GET', url: `/v1/measurements/${profile.id}`, headers: c.auth })).statusCode, 404);
});

test('scanning is rate limited per user (each scan costs Bodygram quota)', async () => {
  const c = await t.createUser();
  let last;
  for (let i = 0; i < 11; i++) {
    last = await t.app.inject({ method: 'POST', url: '/v1/measurements/scan-sessions', headers: c.auth, payload: {} });
  }
  assert.equal(last.statusCode, 429);
  const other = await t.createUser();
  assert.equal((await t.app.inject({ method: 'POST', url: '/v1/measurements/scan-sessions', headers: other.auth, payload: {} })).statusCode, 200);
});

test('helpers: thobe size mapping and JPEG normalisation', () => {
  assert.equal(deriveThobeSizes(null), null);
  assert.deepEqual(deriveThobeSizes([{ name: 'neckGirth', unit: 'mm', value: 385 }]), { unit: 'cm', neck: 38.5 });
  assert.equal(normalizeJpegBase64('not base64!'), null);
  assert.equal(normalizeJpegBase64(`data:image/jpeg;base64,${JPEG}`), JPEG);
});
