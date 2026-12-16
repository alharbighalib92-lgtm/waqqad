// AL-MUFASSAL: home measurement providers. They work only after staff approve their
// identity, freelance document and IBAN, and only while their document is valid.
//
// Customers create home measurement requests; approved, online Al-Mufassal in the same
// city within the radius see them (area and distance only, no name, phone or street);
// the first to accept gets the job. Contact details are visible only while the job is
// active.
import { z } from 'zod';
import { withTransaction, afterCommit } from '../../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { parse, uuidParam } from '../../lib/validate.js';
import { isValidSaudiId, maskIban, normalizeIban } from '../../lib/secure.js';
import { getSettings } from '../../services/settings.js';
import { FIELD_CHECKS, addDays, today } from '../verification/service.js';
import { attachDocuments, applicationDocuments, publicChecks } from '../verification/applicant.js';
import { thobeSchema } from './thobe.js';
import { addressSnapshot } from '../orders/routes.js';

const EDITABLE = ['pending', 'documents_required', 'rejected'];
const JOB_FLOW = { accepted: 'on_the_way', on_the_way: 'arrived', arrived: 'measurement_started', measurement_started: 'measurement_completed' };
const ACTIVE_JOB = ['accepted', 'on_the_way', 'arrived', 'measurement_started', 'measurement_completed'];
const MAX_ACTIVE_JOBS = 3;

// Great-circle distance in km.
export function distanceKm(lat1, lng1, lat2, lng2) {
  const r = (d) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

export function presentMufassalApplication(p, { checks, documents, user } = {}) {
  return {
    status: p.status,
    status_reason: p.status_reason,
    full_name: user?.full_name,
    national_id: `******${p.national_id_last4}`,
    freelance_doc_number: p.freelance_doc_number,
    freelance_doc_expiry: p.freelance_doc_expiry,
    region: p.region,
    city: p.city,
    address: p.address,
    iban: maskIban(p.iban_last4),
    bank_name: p.bank_name,
    online: p.online,
    submitted_at: p.submitted_at,
    reviewed_at: p.reviewed_at,
    ...(checks ? { checks: publicChecks(checks) } : {}),
    ...(documents ? { documents } : {}),
  };
}

function jobForMufassal(j, customer) {
  const active = ACTIVE_JOB.includes(j.status);
  return {
    id: j.id,
    number: j.number,
    status: j.status,
    city: j.city,
    district: j.address?.district,
    preferred_time: j.preferred_time,
    notes: active ? j.notes : undefined,
    address: active ? j.address : undefined,
    customer: customer ? { name: active ? customer.full_name : customer.full_name?.split(' ')[0], phone: active ? customer.phone : undefined } : undefined,
    payout_halalas: j.payout_halalas,
    accepted_at: j.accepted_at,
    submitted_at: j.submitted_at,
    created_at: j.created_at,
  };
}

const applicationBody = z.object({
  national_id: z.string().refine(isValidSaudiId, 'Enter a valid national ID or Iqama number'),
  freelance_doc_number: z.string().trim().min(4).max(40),
  freelance_doc_expiry: z.iso.date(),
  region: z.string().trim().min(2).max(60),
  city: z.string().trim().min(2).max(60),
  address: z.string().trim().min(5).max(300),
  iban: z.string().max(40),
  bank_name: z.string().trim().min(2).max(80),
  accept_terms: z.literal(true),
  documents: z.object({
    freelance_certificate: z.uuid(),
    national_id: z.uuid(),
    personal_photo: z.uuid().optional(),
  }),
});

export async function mufassalRoutes(app, { db, config, crypto, notifier, verification }) {
  const mufassal = app.requireRole('mufassal');
  const profileOf = async (userId, c = db) => (await c.query('SELECT * FROM mufassal_profiles WHERE user_id = $1', [userId])).rows[0];
  // Approved, with a document that has not expired.
  const workingProfile = async (req) => {
    const p = await profileOf(req.user.id);
    if (!p) throw notFound('Application');
    if (p.status !== 'approved') throw forbidden('Your account is not approved');
    if (p.freelance_doc_expiry < today()) throw forbidden('Your freelance document has expired');
    return p;
  };

  // ---- Application ----
  app.put('/v1/mufassal/application', { preHandler: mufassal }, async (req) => {
    const b = parse(applicationBody, req.body);
    const iban = normalizeIban(b.iban);
    if (!iban) throw badRequest('invalid_iban', 'Enter a valid Saudi IBAN (SA + 22 digits)');
    if (b.freelance_doc_expiry < addDays(config.DOCUMENT_MIN_VALID_DAYS)) throw badRequest('document_expiring', `The freelance document must be valid for at least ${config.DOCUMENT_MIN_VALID_DAYS} days`);
    const idIndex = crypto.blindIndex(b.national_id);
    const ibanIndex = crypto.blindIndex(iban);

    const result = await withTransaction(db, async (c) => {
      const existing = (await c.query('SELECT * FROM mufassal_profiles WHERE user_id = $1 FOR UPDATE', [req.user.id])).rows[0];
      if (existing && !EDITABLE.includes(existing.status)) throw conflict('not_editable', `The application cannot be changed while it is ${existing.status}`);
      const dupId = await c.query(`SELECT 1 FROM mufassal_profiles WHERE national_id_index = $1 AND status <> 'rejected' AND user_id <> $2`, [idIndex, req.user.id]);
      if (dupId.rowCount) throw conflict('national_id_in_use', 'This ID is already registered');
      const dupDoc = await c.query(`SELECT 1 FROM mufassal_profiles WHERE freelance_doc_number = $1 AND status <> 'rejected' AND user_id <> $2`, [b.freelance_doc_number, req.user.id]);
      if (dupDoc.rowCount) throw conflict('document_in_use', 'This freelance document is already registered');

      const changed = [];
      if (existing) {
        if (existing.national_id_index !== idIndex) changed.push(FIELD_CHECKS.national_id);
        if (existing.freelance_doc_number !== b.freelance_doc_number || existing.freelance_doc_expiry !== b.freelance_doc_expiry) changed.push('freelance_document');
        if (existing.iban_index !== ibanIndex || existing.bank_name !== b.bank_name) changed.push('iban');
      }
      const p = (await c.query(
        `INSERT INTO mufassal_profiles (user_id, national_id_enc, national_id_index, national_id_last4, freelance_doc_number, freelance_doc_expiry,
                                        region, city, address, iban_enc, iban_index, iban_last4, bank_name, terms_accepted_at, status, submitted_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, now(), 'pending', now())
         ON CONFLICT (user_id) DO UPDATE SET national_id_enc = EXCLUDED.national_id_enc, national_id_index = EXCLUDED.national_id_index,
           national_id_last4 = EXCLUDED.national_id_last4, freelance_doc_number = EXCLUDED.freelance_doc_number,
           freelance_doc_expiry = EXCLUDED.freelance_doc_expiry, region = EXCLUDED.region, city = EXCLUDED.city, address = EXCLUDED.address,
           iban_enc = EXCLUDED.iban_enc, iban_index = EXCLUDED.iban_index, iban_last4 = EXCLUDED.iban_last4, bank_name = EXCLUDED.bank_name,
           terms_accepted_at = now(), status = 'pending', status_reason = NULL, submitted_at = now(), updated_at = now()
         RETURNING *`,
        [req.user.id, crypto.encrypt(b.national_id), idIndex, b.national_id.slice(-4), b.freelance_doc_number, b.freelance_doc_expiry,
          b.region, b.city, b.address, crypto.encrypt(iban), ibanIndex, iban.slice(-4), b.bank_name],
      )).rows[0];
      if (await attachDocuments(c, { ownerId: req.user.id, subjectType: 'mufassal', subjectId: req.user.id, docs: b.documents })) changed.push('documents');
      const owner = (await c.query('SELECT * FROM users WHERE id = $1', [req.user.id])).rows[0];
      await verification.syncChecks(c, 'mufassal', req.user.id, owner, existing ? changed : []);
      const duplicateIban = await verification.flagDuplicateIban(c, 'mufassal', req.user.id, ibanIndex);
      await audit(c, { actor: req.user, action: existing ? 'mufassal.resubmitted' : 'mufassal.applied', entityType: 'mufassal', entityId: req.user.id, ip: req.ip });
      return { p, duplicateIban, owner };
    });
    notifier.notifyStaff('mufassal:review', 'admin_new_mufassal', {}, { mufassal_id: req.user.id });
    if (result.duplicateIban) notifier.notifyStaff('mufassal:review', 'admin_suspicious', { details: 'IBAN used by more than one account (Al-Mufassal application)' }, { mufassal_id: req.user.id });
    return presentMufassalApplication(result.p, {
      user: result.owner,
      checks: await verification.checksOf(db, 'mufassal', req.user.id),
      documents: await applicationDocuments(db, 'mufassal', req.user.id),
    });
  });

  app.get('/v1/mufassal/application', { preHandler: mufassal }, async (req) => {
    const p = await profileOf(req.user.id);
    if (!p) return { status: 'not_submitted' };
    return presentMufassalApplication(p, {
      user: req.user,
      checks: await verification.checksOf(db, 'mufassal', req.user.id),
      documents: await applicationDocuments(db, 'mufassal', req.user.id),
    });
  });

  // ---- Availability (location is kept only as the latest point, for matching) ----
  app.post('/v1/mufassal/availability', { preHandler: mufassal }, async (req) => {
    const b = parse(z.object({ online: z.boolean(), lat: z.number().min(16).max(33).optional(), lng: z.number().min(34).max(56).optional() })
      .refine((v) => !v.online || (v.lat !== undefined && v.lng !== undefined), 'Location is required to go online'), req.body);
    await workingProfile(req);
    await db.query(
      `UPDATE mufassal_profiles SET online = $2::boolean, last_lat = CASE WHEN $2::boolean THEN $3::double precision END,
              last_lng = CASE WHEN $2::boolean THEN $4::double precision END,
              last_seen_at = now(), updated_at = now() WHERE user_id = $1`,
      [req.user.id, b.online, b.lat ?? null, b.lng ?? null],
    );
    return { online: b.online };
  });

  // ---- Home (summary) ----
  app.get('/v1/mufassal/home', { preHandler: mufassal }, async (req) => {
    const p = await profileOf(req.user.id);
    if (!p) return { account_status: 'not_submitted' };
    const settings = await getSettings(db, config);
    const jobs = (await db.query(
      `SELECT count(*) FILTER (WHERE status = ANY($2))::int AS active, count(*) FILTER (WHERE status = 'submitted')::int AS completed,
              avg(customer_rating) AS rating, count(customer_rating)::int AS ratings
         FROM home_measurement_requests WHERE mufassal_id = $1`,
      [req.user.id, ACTIVE_JOB],
    )).rows[0];
    let nearby = 0;
    if (p.status === 'approved' && p.online && p.last_lat !== null) {
      const open = (await db.query(`SELECT lat, lng FROM home_measurement_requests WHERE status = 'new_request' AND city ILIKE $1`, [p.city])).rows;
      nearby = open.filter((r) => distanceKm(p.last_lat, p.last_lng, r.lat, r.lng) <= settings.mufassal_radius_km).length;
    }
    const balance = await earningsBalance(db, req.user.id);
    return {
      account_status: p.status,
      online: p.online,
      nearby_requests: nearby,
      accepted_requests: jobs.active,
      completed_requests: jobs.completed,
      earnings: balance,
      rating: jobs.rating === null ? null : Number(Number(jobs.rating).toFixed(1)),
      ratings_count: jobs.ratings,
    };
  });

  // ---- Jobs ----
  app.get('/v1/mufassal/jobs/available', { preHandler: mufassal }, async (req) => {
    const p = await workingProfile(req);
    if (!p.online || p.last_lat === null) return { jobs: [], online: false };
    const settings = await getSettings(db, config);
    const { rows } = await db.query(`SELECT * FROM home_measurement_requests WHERE status = 'new_request' AND city ILIKE $1 ORDER BY created_at LIMIT 200`, [p.city]);
    const jobs = rows
      .map((j) => ({ ...j, distance: distanceKm(p.last_lat, p.last_lng, j.lat, j.lng) }))
      .filter((j) => j.distance <= settings.mufassal_radius_km)
      .sort((a, b) => a.distance - b.distance)
      .map((j) => ({ ...jobForMufassal(j), distance_km: Math.round(j.distance * 10) / 10 }));
    return { jobs, online: true };
  });

  app.post('/v1/mufassal/jobs/:id/accept', { preHandler: mufassal }, async (req) => {
    const p = await workingProfile(req);
    const id = uuidParam(req.params.id, 'Request');
    const job = await withTransaction(db, async (c) => {
      const active = (await c.query(`SELECT count(*)::int AS n FROM home_measurement_requests WHERE mufassal_id = $1 AND status = ANY($2)`, [req.user.id, ACTIVE_JOB])).rows[0].n;
      if (active >= MAX_ACTIVE_JOBS) throw conflict('too_many_jobs', `Finish your current jobs first (max ${MAX_ACTIVE_JOBS})`);
      const j = (await c.query(`SELECT * FROM home_measurement_requests WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (!j || j.city.toLowerCase() !== p.city.toLowerCase()) throw notFound('Request');
      if (j.status !== 'new_request') throw conflict('already_taken', 'This request is no longer available');
      const u = (await c.query(
        `UPDATE home_measurement_requests SET status = 'accepted', mufassal_id = $2, accepted_at = now(), updated_at = now() WHERE id = $1 RETURNING *`,
        [id, req.user.id],
      )).rows[0];
      await c.query(`INSERT INTO home_request_history (request_id, from_status, to_status, actor_user_id) VALUES ($1, 'new_request', 'accepted', $2)`, [id, req.user.id]);
      await audit(c, { actor: req.user, action: 'home_request.accepted', entityType: 'home_request', entityId: id, ip: req.ip });
      afterCommit(c, () => notifier.notify(u.customer_id, 'home_accepted', { name: req.user.full_name?.split(' ')[0], number: u.number }, { request_id: u.id }));
      afterCommit(c, () => notifier.notify(req.user.id, 'mufassal_assigned', { number: u.number }, { request_id: u.id }));
      return u;
    });
    const customer = (await db.query('SELECT full_name, phone FROM users WHERE id = $1', [job.customer_id])).rows[0];
    return jobForMufassal(job, customer);
  });

  app.get('/v1/mufassal/jobs', { preHandler: mufassal }, async (req) => {
    const { rows } = await db.query(
      `SELECT j.*, u.full_name, u.phone FROM home_measurement_requests j JOIN users u ON u.id = j.customer_id
        WHERE j.mufassal_id = $1 ORDER BY j.created_at DESC LIMIT 200`,
      [req.user.id],
    );
    return { jobs: rows.map((j) => jobForMufassal(j, { full_name: j.full_name, phone: j.phone })) };
  });

  app.get('/v1/mufassal/jobs/:id', { preHandler: mufassal }, async (req) => {
    const j = (await db.query(
      `SELECT j.*, u.full_name, u.phone FROM home_measurement_requests j JOIN users u ON u.id = j.customer_id WHERE j.id = $1 AND j.mufassal_id = $2`,
      [uuidParam(req.params.id, 'Request'), req.user.id],
    )).rows[0];
    if (!j) throw notFound('Request');
    return jobForMufassal(j, { full_name: j.full_name, phone: j.phone });
  });

  app.post('/v1/mufassal/jobs/:id/status', { preHandler: mufassal }, async (req) => {
    await workingProfile(req);
    const { status } = parse(z.object({ status: z.enum(['on_the_way', 'arrived', 'measurement_started', 'measurement_completed']) }), req.body);
    const id = uuidParam(req.params.id, 'Request');
    return withTransaction(db, async (c) => {
      const j = (await c.query('SELECT * FROM home_measurement_requests WHERE id = $1 AND mufassal_id = $2 FOR UPDATE', [id, req.user.id])).rows[0];
      if (!j) throw notFound('Request');
      if (JOB_FLOW[j.status] !== status) throw conflict('invalid_transition', `Cannot move from ${j.status} to ${status}`);
      await c.query('UPDATE home_measurement_requests SET status = $2, updated_at = now() WHERE id = $1', [id, status]);
      await c.query(`INSERT INTO home_request_history (request_id, from_status, to_status, actor_user_id) VALUES ($1, $2, $3, $4)`, [id, j.status, status, req.user.id]);
      if (status === 'on_the_way' || status === 'arrived') {
        afterCommit(c, () => notifier.notify(j.customer_id, `home_${status}`, {}, { request_id: id }));
      }
      return { id, status };
    });
  });

  // Submitting the measurements saves them to the customer's account and books the payout.
  app.post('/v1/mufassal/jobs/:id/submit', { preHandler: mufassal }, async (req) => {
    await workingProfile(req);
    const b = parse(z.object({ thobe: thobeSchema, notes: z.string().max(500).optional() }), req.body);
    const id = uuidParam(req.params.id, 'Request');
    return withTransaction(db, async (c) => {
      const j = (await c.query('SELECT * FROM home_measurement_requests WHERE id = $1 AND mufassal_id = $2 FOR UPDATE', [id, req.user.id])).rows[0];
      if (!j) throw notFound('Request');
      if (j.status !== 'measurement_completed') throw conflict('invalid_transition', 'Mark the measurement as completed first');
      const mp = (await c.query(
        `INSERT INTO measurement_profiles (user_id, source, label, status, input, thobe)
         VALUES ($1, 'mufassal', $2, 'success', $3, $4) RETURNING id`,
        [j.customer_id, `Al-Mufassal #${j.number}`, { home_request_id: j.id, mufassal_id: req.user.id, notes: b.notes ?? null }, b.thobe],
      )).rows[0];
      await c.query(
        `UPDATE home_measurement_requests SET status = 'submitted', submitted_at = now(), measurement_profile_id = $2, updated_at = now() WHERE id = $1`,
        [id, mp.id],
      );
      await c.query(`INSERT INTO home_request_history (request_id, from_status, to_status, actor_user_id) VALUES ($1, 'measurement_completed', 'submitted', $2)`, [id, req.user.id]);
      await c.query(
        `INSERT INTO payout_entries (payee_type, payee_id, entry_type, amount_halalas, reference_type, reference_id)
         VALUES ('mufassal', $1, 'earning', $2, 'home_request', $3) ON CONFLICT DO NOTHING`,
        [req.user.id, j.payout_halalas, j.id],
      );
      await audit(c, { actor: req.user, action: 'home_request.submitted', entityType: 'home_request', entityId: id, details: { profile_id: mp.id }, ip: req.ip });
      afterCommit(c, () => notifier.notify(j.customer_id, 'home_submitted', {}, { request_id: id, measurement_profile_id: mp.id }));
      return { id, status: 'submitted', measurement_profile_id: mp.id };
    });
  });

  // ---- Earnings ----
  app.get('/v1/mufassal/earnings', { preHandler: mufassal }, async (req) => {
    const balance = await earningsBalance(db, req.user.id);
    const { rows } = await db.query(
      `SELECT e.entry_type, e.amount_halalas, e.reference_type, e.reference_id, e.bank_reference, e.note, e.created_at, j.number AS request_number
         FROM payout_entries e LEFT JOIN home_measurement_requests j ON e.reference_type = 'home_request' AND j.id::text = e.reference_id
        WHERE e.payee_type = 'mufassal' AND e.payee_id = $1 ORDER BY e.id DESC LIMIT 500`,
      [req.user.id],
    );
    return {
      ...balance,
      transfers: rows.filter((r) => r.entry_type === 'transfer').map((r) => ({ amount_halalas: -r.amount_halalas, bank_reference: r.bank_reference, at: r.created_at })),
      entries: rows,
    };
  });
}

export async function earningsBalance(db, mufassalId) {
  const r = (await db.query(
    `SELECT COALESCE(sum(amount_halalas) FILTER (WHERE entry_type IN ('earning','adjustment')), 0)::int AS earned,
            COALESCE(-sum(amount_halalas) FILTER (WHERE entry_type = 'transfer'), 0)::int AS transferred,
            count(*) FILTER (WHERE entry_type = 'earning')::int AS completed
       FROM payout_entries WHERE payee_type = 'mufassal' AND payee_id = $1`,
    [mufassalId],
  )).rows[0];
  return { total_earned_halalas: r.earned, transferred_halalas: r.transferred, due_halalas: r.earned - r.transferred, completed_requests: r.completed };
}

// Customer side: request a home measurement, follow it, cancel before the visit, rate it.
export async function homeRequestRoutes(app, { db, config, notifier }) {
  const customer = app.requireRole('customer');

  app.post('/v1/measurements/home-requests', { preHandler: customer, config: { rateLimit: { max: 5, timeWindow: '1 hour' } } }, async (req, reply) => {
    const b = parse(z.object({ address_id: z.uuid(), preferred_time: z.iso.datetime({ offset: true }).optional(), notes: z.string().max(500).optional() }), req.body);
    const a = (await db.query('SELECT * FROM addresses WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL', [b.address_id, req.user.id])).rows[0];
    if (!a) throw badRequest('invalid_address', 'Address not found');
    if (a.lat === null || a.lng === null) throw badRequest('location_required', 'Pin the address on the map first');
    const open = await db.query(`SELECT 1 FROM home_measurement_requests WHERE customer_id = $1 AND status IN ('new_request','accepted','on_the_way','arrived','measurement_started','measurement_completed')`, [req.user.id]);
    if (open.rowCount) throw conflict('request_open', 'You already have an open measurement request');
    const settings = await getSettings(db, config);
    const j = (await db.query(
      `INSERT INTO home_measurement_requests (customer_id, address, city, lat, lng, preferred_time, notes, payout_halalas)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [req.user.id, addressSnapshot(a), a.city, a.lat, a.lng, b.preferred_time ?? null, b.notes ?? null, settings.mufassal_payout_halalas],
    )).rows[0];
    await db.query(`INSERT INTO home_request_history (request_id, to_status, actor_user_id) VALUES ($1, 'new_request', $2)`, [j.id, req.user.id]);
    await audit(db, { actor: req.user, action: 'home_request.created', entityType: 'home_request', entityId: j.id, ip: req.ip });
    // Tell approved, online Al-Mufassal nearby.
    const { rows: near } = await db.query(
      `SELECT user_id, last_lat, last_lng FROM mufassal_profiles
        WHERE status = 'approved' AND online AND freelance_doc_expiry >= CURRENT_DATE AND city ILIKE $1 AND last_lat IS NOT NULL`,
      [a.city],
    );
    const ids = near.filter((m) => distanceKm(m.last_lat, m.last_lng, a.lat, a.lng) <= settings.mufassal_radius_km).map((m) => m.user_id);
    if (ids.length) notifier.notify(ids, 'mufassal_nearby', { city: a.city }, { request_id: j.id });
    return reply.code(201).send(customerView(j));
  });

  app.get('/v1/measurements/home-requests', { preHandler: customer }, async (req) => {
    const { rows } = await db.query(
      `SELECT j.*, u.full_name AS m_name, u.phone AS m_phone FROM home_measurement_requests j LEFT JOIN users u ON u.id = j.mufassal_id
        WHERE j.customer_id = $1 ORDER BY j.created_at DESC LIMIT 50`,
      [req.user.id],
    );
    return { requests: rows.map(customerView) };
  });

  app.post('/v1/measurements/home-requests/:id/cancel', { preHandler: customer }, async (req) => {
    const b = parse(z.object({ reason: z.string().trim().max(300).optional() }), req.body);
    const r = await db.query(
      `UPDATE home_measurement_requests SET status = 'cancelled', cancel_reason = $3, updated_at = now()
        WHERE id = $1 AND customer_id = $2 AND status IN ('new_request','accepted') RETURNING id, mufassal_id, status`,
      [uuidParam(req.params.id, 'Request'), req.user.id, b.reason ?? null],
    );
    if (!r.rowCount) throw conflict('not_cancellable', 'This request can no longer be cancelled');
    await db.query(`INSERT INTO home_request_history (request_id, to_status, actor_user_id) VALUES ($1, 'cancelled', $2)`, [r.rows[0].id, req.user.id]);
    return { status: 'cancelled' };
  });

  app.post('/v1/measurements/home-requests/:id/rate', { preHandler: customer }, async (req) => {
    const b = parse(z.object({ rating: z.number().int().min(1).max(5) }), req.body);
    const r = await db.query(
      `UPDATE home_measurement_requests SET customer_rating = $3 WHERE id = $1 AND customer_id = $2 AND status = 'submitted' AND customer_rating IS NULL`,
      [uuidParam(req.params.id, 'Request'), req.user.id, b.rating],
    );
    if (!r.rowCount) throw conflict('not_ratable', 'You can rate a completed request once');
    return { ok: true };
  });
}

// Manual measurement: the customer enters sizes they already know.
export async function manualMeasurementRoutes(app, { db }) {
  app.post('/v1/measurements/manual', { preHandler: app.requireRole('customer') }, async (req, reply) => {
    const b = parse(z.object({ label: z.string().trim().max(60).optional(), thobe: thobeSchema }), req.body);
    const mp = (await db.query(
      `INSERT INTO measurement_profiles (user_id, source, label, status, input, thobe) VALUES ($1, 'manual', $2, 'success', '{}', $3) RETURNING id, source, label, status, thobe, created_at`,
      [req.user.id, b.label ?? null, b.thobe],
    )).rows[0];
    return reply.code(201).send(mp);
  });
}

function customerView(j) {
  const active = ACTIVE_JOB.includes(j.status);
  return {
    id: j.id,
    number: j.number,
    status: j.status,
    address: j.address,
    preferred_time: j.preferred_time,
    mufassal: j.mufassal_id && j.m_name ? { name: j.m_name.split(' ')[0], phone: active ? j.m_phone : undefined } : null,
    measurement_profile_id: j.measurement_profile_id,
    created_at: j.created_at,
  };
}
