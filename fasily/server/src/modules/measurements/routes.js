// AI body measurement with Bodygram.
//
// Two ways to scan, both keep the Bodygram API key on this server:
//  A. Hosted Bodygram Scanner (recommended for the phone camera): the app asks for a scan
//     session, opens the returned scanner URL (WebView / iframe), and when the scanner posts
//     "scan completed" (type 2) the app sends the scanId here. We only accept a scan whose
//     customScanId is the session we issued to this user.
//  B. Direct API: the app sends stats (and optionally front + right JPEG photos); we call
//     Bodygram and store the result. Photos are passed through and never stored.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTransaction } from '../../db/pool.js';
import { audit } from '../../lib/audit.js';
import { badRequest, conflict, forbidden, notFound, UpstreamError } from '../../lib/errors.js';
import { deriveThobeSizes, normalizeJpegBase64 } from '../../integrations/bodygram.js';
import { isUuid } from '../payments/service.js';

const stats = {
  age: z.number().int().min(5).max(90),
  gender: z.enum(['male', 'female']),
  height_cm: z.number().min(50).max(250),
  weight_kg: z.number().min(10).max(200),
};

const sessionBody = z.object({
  locale: z.enum(['ar', 'en']).default('ar'),
  prefill: z.object(stats).optional(),
});

const scanBody = z.object({
  ...stats,
  label: z.string().trim().max(60).optional(),
  front_photo: z.string().max(12_000_000).optional(),
  right_photo: z.string().max(12_000_000).optional(),
});

const parse = (schema, data) => {
  const r = schema.safeParse(data ?? {});
  if (!r.success) throw badRequest('validation_error', 'Invalid request', z.flattenError(r.error).fieldErrors);
  return r.data;
};

function present(p) {
  return {
    id: p.id,
    source: p.source,
    label: p.label,
    status: p.status,
    error_code: p.error_code,
    input: p.input,
    thobe: p.thobe,
    measurements: p.measurements,
    body_composition: p.body_composition,
    posture: p.posture,
    has_avatar: Boolean(p.bodygram_scan_id) && p.status === 'success',
    created_at: p.created_at,
  };
}

function inputFromEntry(entry) {
  const i = entry?.input?.photoScan || entry?.input?.statsEstimations || {};
  return {
    age: i.age ?? null,
    gender: i.gender ?? null,
    height_mm: i.height ?? null,
    weight_g: i.weight ?? null,
  };
}

async function saveProfile(c, { id, userId, source, label, entry, input }) {
  const ok = entry.status === 'success';
  const { rows } = await c.query(
    `INSERT INTO measurement_profiles
       (id, user_id, source, label, bodygram_scan_id, status, error_code, input, measurements, thobe, body_composition, posture)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
    [
      id,
      userId,
      source,
      label ?? null,
      entry.id,
      ok ? 'success' : 'failure',
      ok ? null : entry.error?.code ?? 'unknown',
      input,
      ok ? JSON.stringify(entry.measurements ?? []) : null,
      ok ? deriveThobeSizes(entry.measurements) : null,
      ok ? entry.bodyComposition ?? null : null,
      ok ? entry.posture ?? null : null,
    ],
  );
  return rows[0];
}

export async function measurementRoutes(app, { db, bodygram, config }) {
  // Each Bodygram scan costs quota, so scanning is rate limited per user. Rate limiting runs
  // before authentication, so the key is the token's subject read without verification: a
  // forged subject fails authentication right after and never reaches Bodygram.
  const userKey = (req) => {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    const sub = token && app.jwt.decode(token)?.sub;
    return typeof sub === 'string' ? `user:${sub}` : `ip:${req.ip}`;
  };
  const perUser = (max, timeWindow) => ({ rateLimit: { max, timeWindow, keyGenerator: userKey } });

  // A. Hosted scanner: issue a scan session (Bodygram scan token + scanner URL).
  app.post('/v1/measurements/scan-sessions', {
    preHandler: app.requireRole('customer'),
    config: perUser(10, '1 hour'),
  }, async (req) => {
    const body = parse(sessionBody, req.body);
    const sessionId = randomUUID();
    const { token, expiresAt } = await bodygram.createScanToken({
      customScanId: sessionId,
      lifetime: config.BODYGRAM_SCAN_TOKEN_LIFETIME,
    });
    await db.query(
      `INSERT INTO bodygram_scan_sessions (id, user_id, token_expires_at) VALUES ($1, $2, to_timestamp($3))`,
      [sessionId, req.user.id, expiresAt],
    );
    const scannerUrl = bodygram.buildScannerUrl({
      token,
      locale: body.locale,
      prefill: body.prefill && {
        heightCm: body.prefill.height_cm,
        weightKg: body.prefill.weight_kg,
        age: body.prefill.age,
        gender: body.prefill.gender,
      },
    });
    return {
      session_id: sessionId,
      scanner_url: scannerUrl,
      scanner_origin: new URL(config.BODYGRAM_SCANNER_URL).origin,
      expires_at: new Date(expiresAt * 1000).toISOString(),
    };
  });

  // A. Hosted scanner finished: the app sends the scanId from the scanner's type-2 event.
  app.post('/v1/measurements/scan-sessions/:sessionId/complete', { preHandler: app.requireRole('customer') }, async (req) => {
    const { scan_id, label } = parse(
      z.object({ scan_id: z.string().regex(/^scan_[A-Za-z0-9_-]{1,100}$/), label: z.string().trim().max(60).optional() }),
      req.body,
    );
    if (!isUuid(req.params.sessionId)) throw notFound('Scan session');
    const session = (await db.query('SELECT * FROM bodygram_scan_sessions WHERE id = $1 AND user_id = $2', [req.params.sessionId, req.user.id])).rows[0];
    if (!session) throw notFound('Scan session');
    if (session.status === 'completed') {
      if (session.bodygram_scan_id !== scan_id) throw conflict('session_used', 'This scan session was already used');
      const p = (await db.query('SELECT * FROM measurement_profiles WHERE id = $1', [session.profile_id])).rows[0];
      return { profile: present(p) };
    }

    let entry;
    try {
      ({ entry } = await bodygram.getScan(scan_id));
    } catch (err) {
      if (err instanceof UpstreamError && err.status === 404) throw notFound('Scan');
      throw err;
    }
    // The scan must have been made with the token we issued for this session.
    if (entry.customScanId !== session.id) {
      const list = await bodygram.listScans({ customScanId: session.id, limit: 10 });
      if (!(list.results ?? []).some((s) => s.id === scan_id)) throw forbidden('This scan does not belong to this session');
    }

    const profile = await withTransaction(db, async (c) => {
      const locked = (await c.query('SELECT status FROM bodygram_scan_sessions WHERE id = $1 FOR UPDATE', [session.id])).rows[0];
      if (locked.status === 'completed') throw conflict('session_used', 'This scan session was already used');
      const p = await saveProfile(c, { id: randomUUID(), userId: req.user.id, source: 'bodygram_scanner', label, entry, input: inputFromEntry(entry) });
      await c.query(
        `UPDATE bodygram_scan_sessions SET status = 'completed', bodygram_scan_id = $2, profile_id = $3 WHERE id = $1`,
        [session.id, scan_id, p.id],
      );
      await audit(c, { actor: req.user, action: 'measurement.scanned', entityType: 'measurement_profile', entityId: p.id, details: { source: 'bodygram_scanner', status: p.status }, ip: req.ip });
      return p;
    });
    return { profile: present(profile) };
  });

  // B. Direct API scan: stats only, or stats + front and right photos.
  app.post('/v1/measurements/scans', {
    preHandler: app.requireRole('customer'),
    bodyLimit: 25 * 1024 * 1024,
    config: perUser(10, '1 hour'),
  }, async (req, reply) => {
    const body = parse(scanBody, req.body);
    const hasPhotos = body.front_photo !== undefined || body.right_photo !== undefined;
    let frontPhoto;
    let rightPhoto;
    if (hasPhotos) {
      frontPhoto = body.front_photo && normalizeJpegBase64(body.front_photo);
      rightPhoto = body.right_photo && normalizeJpegBase64(body.right_photo);
      if (!frontPhoto || !rightPhoto) throw badRequest('invalid_photos', 'Send both front_photo and right_photo as base64 JPEG');
    }
    const profileId = randomUUID();
    const common = {
      age: body.age,
      gender: body.gender,
      heightMm: Math.round(body.height_cm * 10),
      weightG: Math.round(body.weight_kg * 1000),
      customScanId: profileId,
    };
    const { entry } = hasPhotos
      ? await bodygram.createPhotoScan({ ...common, frontPhoto, rightPhoto })
      : await bodygram.createStatsScan(common);

    const profile = await withTransaction(db, async (c) => {
      const p = await saveProfile(c, {
        id: profileId,
        userId: req.user.id,
        source: hasPhotos ? 'bodygram_photo' : 'bodygram_stats',
        label: body.label,
        entry,
        input: { age: common.age, gender: common.gender, height_mm: common.heightMm, weight_g: common.weightG },
      });
      await audit(c, { actor: req.user, action: 'measurement.scanned', entityType: 'measurement_profile', entityId: p.id, details: { source: p.source, status: p.status }, ip: req.ip });
      return p;
    });
    return reply.code(profile.status === 'success' ? 201 : 422).send({ profile: present(profile) });
  });

  app.get('/v1/measurements', { preHandler: app.requireRole('customer') }, async (req) => {
    const { rows } = await db.query(
      `SELECT * FROM measurement_profiles WHERE user_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC`,
      [req.user.id],
    );
    return { profiles: rows.map(present) };
  });

  const loadOwn = async (req) => {
    if (!isUuid(req.params.profileId)) throw notFound('Measurement profile');
    const p = (await db.query(
      'SELECT * FROM measurement_profiles WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL',
      [req.params.profileId, req.user.id],
    )).rows[0];
    if (!p) throw notFound('Measurement profile');
    return p;
  };

  app.get('/v1/measurements/:profileId', { preHandler: app.requireRole('customer') }, async (req) => present(await loadOwn(req)));

  // 3D avatar as a Wavefront .obj, fetched from Bodygram on demand (not stored here).
  app.get('/v1/measurements/:profileId/avatar.obj', { preHandler: app.requireRole('customer') }, async (req, reply) => {
    const p = await loadOwn(req);
    if (!p.bodygram_scan_id || p.status !== 'success') throw notFound('Avatar');
    const { entry } = await bodygram.getScan(p.bodygram_scan_id);
    if (!entry?.avatar?.data) throw notFound('Avatar');
    reply.header('Cache-Control', 'private, max-age=3600');
    return reply.type('model/obj').send(Buffer.from(entry.avatar.data, 'base64'));
  });

  // Delete a profile here and at Bodygram (PDPL: the customer can erase their body data).
  app.delete('/v1/measurements/:profileId', { preHandler: app.requireRole('customer') }, async (req, reply) => {
    const p = await loadOwn(req);
    const active = await db.query(
      `SELECT 1 FROM orders WHERE measurement_profile_id = $1 AND status NOT IN ('delivered','cancelled','refunded')`,
      [p.id],
    );
    if (active.rowCount) throw conflict('profile_in_use', 'These measurements are used by an order in progress');
    if (p.bodygram_scan_id) {
      try {
        await bodygram.deleteScan(p.bodygram_scan_id);
      } catch (err) {
        if (!(err instanceof UpstreamError && err.status === 404)) throw err;
      }
    }
    await db.query(
      `UPDATE measurement_profiles SET deleted_at = now(), measurements = NULL, thobe = NULL, body_composition = NULL,
         posture = NULL, input = '{}'::jsonb WHERE id = $1`,
      [p.id],
    );
    await audit(db, { actor: req.user, action: 'measurement.deleted', entityType: 'measurement_profile', entityId: p.id, ip: req.ip });
    return reply.code(204).send();
  });
}
