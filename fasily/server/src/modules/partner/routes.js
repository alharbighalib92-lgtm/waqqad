// FASILY Partner (stores): application with documents, products, dashboard, orders and
// SUNMI V2 device pairing. A store is visible to customers and can receive orders only
// after final approval by staff.
import { z } from 'zod';
import { withTransaction } from '../../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { parse, uuidParam } from '../../lib/validate.js';
import { isValidCrNumber, isValidVatNumber, maskIban, maskPhone, normalizeIban, randomToken, sha256 } from '../../lib/secure.js';
import { decodeBase64File, sniffMime } from '../../services/storage.js';
import { FIELD_CHECKS, addDays } from '../verification/service.js';
import { attachDocuments, applicationDocuments, publicChecks } from '../verification/applicant.js';
import { publicProduct } from '../catalog/routes.js';
import { ACTIVE_STATUSES } from '../orders/workflow.js';
import { presentOrder } from '../orders/routes.js';

const EDITABLE = ['pending', 'documents_required', 'rejected'];

export function presentStoreApplication(s, { checks, documents } = {}) {
  return {
    id: s.id,
    status: s.status,
    status_reason: s.status_reason,
    name: s.name,
    trade_name: s.trade_name,
    owner_name: s.owner_name,
    contact_email: s.contact_email,
    contact_phone: s.contact_phone,
    cr_number: s.cr_number,
    cr_expiry: s.cr_expiry,
    unified_number: s.unified_number,
    vat_number: s.vat_number,
    national_address: s.national_address,
    iban: maskIban(s.iban_last4),
    bank_name: s.bank_name,
    description: s.description,
    city: s.city,
    submitted_at: s.submitted_at,
    reviewed_at: s.reviewed_at,
    ...(checks ? { checks: publicChecks(checks) } : {}),
    ...(documents ? { documents } : {}),
  };
}

// What the store sees about the customer: contact and address only while it is needed to
// tailor and hand over the order (data minimisation, PDPL).
export function storeOrderView(o, { items, measurements, customer }) {
  const active = ACTIVE_STATUSES.includes(o.status);
  const base = presentOrder(o, { items });
  return {
    ...base,
    delivery_address: active ? o.delivery_address : { city: o.delivery_address?.city },
    customer: customer && {
      name: active ? customer.full_name : customer.full_name?.split(' ')[0],
      phone: active ? customer.phone : maskPhone(customer.phone),
    },
    measurements: measurements ? { source: measurements.source, thobe: measurements.thobe } : null,
    payment_status: o.paid_at ? 'paid' : 'unpaid',
  };
}

const applicationBody = z.object({
  store_name: z.string().trim().min(2).max(80),
  trade_name: z.string().trim().min(2).max(120),
  owner_name: z.string().trim().min(5).max(100),
  contact_email: z.email().max(200),
  cr_number: z.string().refine(isValidCrNumber, 'Commercial registration number must be 10 digits'),
  cr_expiry: z.iso.date(),
  unified_number: z.string().refine(isValidCrNumber, 'Unified number must be 10 digits').optional(),
  vat_number: z.string().refine(isValidVatNumber, 'VAT number must be 15 digits starting and ending with 3').optional(),
  national_address: z.object({
    building_no: z.string().regex(/^\d{4}$/),
    street: z.string().trim().min(2).max(120),
    district: z.string().trim().min(2).max(80),
    city: z.string().trim().min(2).max(60),
    postal_code: z.string().regex(/^\d{5}$/),
    additional_no: z.string().regex(/^\d{4}$/),
    short_address: z.string().regex(/^[A-Za-z]{4}\d{4}$/).optional(),
  }),
  iban: z.string().max(40),
  bank_name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(1000).optional(),
  documents: z.object({
    cr_certificate: z.uuid(),
    iban_certificate: z.uuid(),
    authorization_letter: z.uuid().optional(),
    ownership_proof: z.uuid().optional(),
  }),
});

const productBody = z.object({
  name: z.string().trim().min(2).max(120),
  fabric_type: z.string().trim().min(2).max(80),
  color: z.string().trim().min(2).max(40),
  collar_type: z.string().trim().min(2).max(60),
  cuff_type: z.string().trim().min(2).max(60),
  price_halalas: z.number().int().min(100).max(10_000_000),
  description: z.string().trim().max(2000).optional(),
  tailoring_days: z.number().int().min(1).max(90),
  image_ids: z.array(z.uuid()).max(10).default([]),
  active: z.boolean().default(true),
});

export async function partnerRoutes(app, { db, config, crypto, storage, notifier, verification, workflow }) {
  const partner = app.requireRole('partner');
  const myStore = async (userId, c = db) => (await c.query('SELECT * FROM stores WHERE owner_user_id = $1', [userId])).rows[0];
  const approvedStore = async (req) => {
    const s = await myStore(req.user.id);
    if (!s) throw notFound('Store');
    if (s.status !== 'approved') throw forbidden('Your store is not approved yet');
    return s;
  };

  // ---- Application ----
  app.put('/v1/partner/application', { preHandler: partner }, async (req) => {
    const b = parse(applicationBody, req.body);
    const iban = normalizeIban(b.iban);
    if (!iban) throw badRequest('invalid_iban', 'Enter a valid Saudi IBAN (SA + 22 digits)');
    if (b.cr_expiry < addDays(config.DOCUMENT_MIN_VALID_DAYS)) throw badRequest('document_expiring', `The commercial registration must be valid for at least ${config.DOCUMENT_MIN_VALID_DAYS} days`);

    const result = await withTransaction(db, async (c) => {
      const existing = (await c.query('SELECT * FROM stores WHERE owner_user_id = $1 FOR UPDATE', [req.user.id])).rows[0];
      if (existing && !EDITABLE.includes(existing.status)) throw conflict('not_editable', `The application cannot be changed while it is ${existing.status}`);
      const dup = await c.query(`SELECT 1 FROM stores WHERE cr_number = $1 AND status <> 'rejected' AND owner_user_id <> $2`, [b.cr_number, req.user.id]);
      if (dup.rowCount) throw conflict('cr_in_use', 'This commercial registration is already registered');

      const ibanIndex = crypto.blindIndex(iban);
      const values = {
        name: b.store_name, trade_name: b.trade_name, owner_name: b.owner_name, contact_email: b.contact_email.toLowerCase(),
        contact_phone: req.user.phone, cr_number: b.cr_number, cr_expiry: b.cr_expiry, unified_number: b.unified_number ?? null,
        vat_number: b.vat_number ?? null, national_address: b.national_address, bank_name: b.bank_name,
        description: b.description ?? null, city: b.national_address.city,
      };
      let store;
      const changed = [];
      if (!existing) {
        store = (await c.query(
          `INSERT INTO stores (owner_user_id, name, trade_name, owner_name, contact_email, contact_phone, cr_number, cr_expiry, unified_number,
                               vat_number, national_address, iban_enc, iban_index, iban_last4, bank_name, description, city, status, submitted_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'pending',now()) RETURNING *`,
          [req.user.id, values.name, values.trade_name, values.owner_name, values.contact_email, values.contact_phone, values.cr_number, values.cr_expiry,
            values.unified_number, values.vat_number, values.national_address, crypto.encrypt(iban), ibanIndex, iban.slice(-4), values.bank_name,
            values.description, values.city],
        )).rows[0];
      } else {
        for (const f of ['trade_name', 'owner_name', 'cr_number', 'unified_number', 'bank_name']) if ((existing[f] ?? null) !== values[f]) changed.push(FIELD_CHECKS[f]);
        if (existing.cr_expiry !== values.cr_expiry) changed.push(FIELD_CHECKS.cr_expiry);
        if (existing.iban_index !== ibanIndex) changed.push('iban');
        store = (await c.query(
          `UPDATE stores SET name=$2, trade_name=$3, owner_name=$4, contact_email=$5, contact_phone=$6, cr_number=$7, cr_expiry=$8, unified_number=$9,
                  vat_number=$10, national_address=$11, iban_enc=$12, iban_index=$13, iban_last4=$14, bank_name=$15, description=$16, city=$17,
                  status='pending', status_reason=NULL, submitted_at=now(), updated_at=now()
            WHERE id = $1 RETURNING *`,
          [existing.id, values.name, values.trade_name, values.owner_name, values.contact_email, values.contact_phone, values.cr_number, values.cr_expiry,
            values.unified_number, values.vat_number, values.national_address, crypto.encrypt(iban), ibanIndex, iban.slice(-4), values.bank_name,
            values.description, values.city],
        )).rows[0];
      }
      const docsChanged = await attachDocuments(c, { ownerId: req.user.id, subjectType: 'store', subjectId: store.id, docs: b.documents });
      if (docsChanged) changed.push('documents');
      const owner = (await c.query('SELECT * FROM users WHERE id = $1', [req.user.id])).rows[0];
      await verification.syncChecks(c, 'store', store.id, owner, existing ? changed : []);
      const duplicateIban = await verification.flagDuplicateIban(c, 'store', store.id, ibanIndex);
      await audit(c, { actor: req.user, action: existing ? 'store.resubmitted' : 'store.applied', entityType: 'store', entityId: store.id, ip: req.ip });
      return { store, duplicateIban, owner };
    });
    notifier.notifyStaff('partners:review', 'admin_new_partner', { name: result.store.name }, { store_id: result.store.id });
    if (result.duplicateIban) notifier.notifyStaff('partners:review', 'admin_suspicious', { details: `IBAN used by more than one account (store ${result.store.name})` }, { store_id: result.store.id });
    const checks = await verification.checksOf(db, 'store', result.store.id);
    return presentStoreApplication(result.store, { checks, documents: await applicationDocuments(db, 'store', result.store.id) });
  });

  app.get('/v1/partner/application', { preHandler: partner }, async (req) => {
    const s = await myStore(req.user.id);
    if (!s) return { status: 'not_submitted' };
    const checks = await verification.checksOf(db, 'store', s.id);
    return presentStoreApplication(s, { checks, documents: await applicationDocuments(db, 'store', s.id) });
  });

  // ---- Media (public product images / logo) ----
  app.post('/v1/partner/media', { preHandler: partner, bodyLimit: 8 * 1024 * 1024, config: { rateLimit: { max: 60, timeWindow: '1 hour' } } }, async (req, reply) => {
    const s = await myStore(req.user.id);
    if (!s || ['rejected', 'suspended'].includes(s.status)) throw forbidden('Submit your store application first');
    const b = parse(z.object({ file: z.string().min(10) }), req.body);
    const buf = decodeBase64File(b.file, 5 * 1024 * 1024);
    if (!buf) throw badRequest('invalid_file', 'Send the image as base64, at most 5 MB');
    const mime = sniffMime(buf);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) throw badRequest('invalid_file_type', 'Only JPEG, PNG or WebP images');
    const key = await storage.put('media', buf);
    const m = (await db.query('INSERT INTO media (store_id, mime, size_bytes, storage_key) VALUES ($1, $2, $3, $4) RETURNING id', [s.id, mime, buf.length, key])).rows[0];
    return reply.code(201).send({ id: m.id, url: `/v1/media/${m.id}` });
  });

  app.put('/v1/partner/logo', { preHandler: partner }, async (req) => {
    const s = await myStore(req.user.id);
    if (!s) throw notFound('Store');
    const { media_id } = parse(z.object({ media_id: z.uuid() }), req.body);
    const own = await db.query('SELECT 1 FROM media WHERE id = $1 AND store_id = $2', [media_id, s.id]);
    if (!own.rowCount) throw badRequest('invalid_media', 'Image not found');
    await db.query('UPDATE stores SET logo_media_id = $2, updated_at = now() WHERE id = $1', [s.id, media_id]);
    return { ok: true };
  });

  // ---- Products ----
  const checkImages = async (storeId, ids) => {
    if (!ids.length) return;
    const { rows } = await db.query('SELECT id FROM media WHERE id = ANY($1::uuid[]) AND store_id = $2', [ids, storeId]);
    if (rows.length !== new Set(ids).size) throw badRequest('invalid_media', 'One or more images were not found');
  };

  app.get('/v1/partner/products', { preHandler: partner }, async (req) => {
    const s = await myStore(req.user.id);
    if (!s) return { products: [] };
    const { rows } = await db.query('SELECT * FROM products WHERE store_id = $1 ORDER BY created_at DESC', [s.id]);
    return { products: rows.map((p) => ({ ...publicProduct(p), active: p.active })) };
  });

  app.post('/v1/partner/products', { preHandler: partner }, async (req, reply) => {
    const s = await myStore(req.user.id);
    if (!s || ['rejected', 'suspended'].includes(s.status)) throw forbidden('Submit your store application first');
    const b = parse(productBody, req.body);
    await checkImages(s.id, b.image_ids);
    const p = (await db.query(
      `INSERT INTO products (store_id, name, fabric_type, color, collar_type, cuff_type, price_halalas, description, tailoring_days, image_ids, active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [s.id, b.name, b.fabric_type, b.color, b.collar_type, b.cuff_type, b.price_halalas, b.description ?? null, b.tailoring_days, b.image_ids, b.active],
    )).rows[0];
    await audit(db, { actor: req.user, action: 'product.created', entityType: 'product', entityId: p.id, details: { price: p.price_halalas }, ip: req.ip });
    return reply.code(201).send({ ...publicProduct(p), active: p.active });
  });

  app.patch('/v1/partner/products/:id', { preHandler: partner }, async (req) => {
    const s = await myStore(req.user.id);
    if (!s) throw notFound('Product');
    const b = parse(productBody.partial(), req.body);
    if (b.image_ids) await checkImages(s.id, b.image_ids);
    const cur = (await db.query('SELECT * FROM products WHERE id = $1 AND store_id = $2', [uuidParam(req.params.id, 'Product'), s.id])).rows[0];
    if (!cur) throw notFound('Product');
    const n = { ...cur, ...Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) };
    const p = (await db.query(
      `UPDATE products SET name=$2, fabric_type=$3, color=$4, collar_type=$5, cuff_type=$6, price_halalas=$7, description=$8, tailoring_days=$9,
              image_ids=$10, active=$11, updated_at=now() WHERE id = $1 RETURNING *`,
      [cur.id, n.name, n.fabric_type, n.color, n.collar_type, n.cuff_type, n.price_halalas, n.description, n.tailoring_days, n.image_ids, n.active],
    )).rows[0];
    if (cur.price_halalas !== p.price_halalas) {
      await audit(db, { actor: req.user, action: 'product.price_changed', entityType: 'product', entityId: p.id, details: { from: cur.price_halalas, to: p.price_halalas }, ip: req.ip });
    }
    return { ...publicProduct(p), active: p.active };
  });

  // Products in past orders are kept (deactivated), never deleted.
  app.delete('/v1/partner/products/:id', { preHandler: partner }, async (req) => {
    const s = await myStore(req.user.id);
    const r = s && await db.query('UPDATE products SET active = false, updated_at = now() WHERE id = $1 AND store_id = $2', [uuidParam(req.params.id, 'Product'), s.id]);
    if (!r?.rowCount) throw notFound('Product');
    return { ok: true };
  });

  // ---- Dashboard ----
  app.get('/v1/partner/dashboard', { preHandler: partner }, async (req) => {
    const s = await myStore(req.user.id);
    if (!s) throw notFound('Store');
    const counts = (await db.query(
      `SELECT count(*) FILTER (WHERE paid_at IS NOT NULL)::int AS total,
              count(*) FILTER (WHERE status = 'new')::int AS new,
              count(*) FILTER (WHERE status = ANY($2))::int AS active,
              count(*) FILTER (WHERE status = 'delivered')::int AS completed
         FROM orders WHERE store_id = $1`,
      [s.id, ACTIVE_STATUSES.filter((x) => x !== 'new')],
    )).rows[0];
    const revenue = (await db.query(`SELECT COALESCE(sum(amount_halalas), 0)::int AS v FROM ledger_entries WHERE store_id = $1 AND account = 'store_payable'`, [s.id])).rows[0].v;
    const transferred = (await db.query(`SELECT COALESCE(-sum(amount_halalas), 0)::int AS v FROM payout_entries WHERE payee_type = 'store' AND payee_id = $1 AND entry_type = 'transfer'`, [s.id])).rows[0].v;
    const reviews = (await db.query(`SELECT count(*)::int AS n, avg(rating) AS avg FROM reviews WHERE store_id = $1 AND NOT hidden`, [s.id])).rows[0];
    return {
      store_status: s.status,
      total_orders: counts.total,
      new_orders: counts.new,
      active_orders: counts.active,
      completed_orders: counts.completed,
      total_revenue_halalas: revenue,                 // store's share after FASILY commission, net of refunds
      pending_payments_halalas: revenue - transferred, // earned but not yet transferred
      reviews: { count: reviews.n, average: reviews.avg === null ? null : Number(Number(reviews.avg).toFixed(1)) },
    };
  });

  // ---- Orders ----
  app.get('/v1/partner/orders', { preHandler: partner }, async (req) => {
    const s = await approvedStore(req);
    const q = parse(z.object({ status: z.string().max(30).optional() }), req.query);
    const { rows } = await db.query(
      `SELECT o.*, split_part(u.full_name, ' ', 1) AS customer_first_name FROM orders o JOIN users u ON u.id = o.customer_id
        WHERE o.store_id = $1 AND o.status <> 'pending_payment' AND ($2::text IS NULL OR o.status = $2)
        ORDER BY o.created_at DESC LIMIT 200`,
      [s.id, q.status ?? null],
    );
    return { orders: rows.map((o) => ({ ...presentOrder(o), delivery_address: { city: o.delivery_address?.city }, customer_first_name: o.customer_first_name })) };
  });

  app.get('/v1/partner/orders/:id', { preHandler: partner }, async (req) => {
    const s = await approvedStore(req);
    return loadStoreOrder(db, s.id, uuidParam(req.params.id, 'Order'));
  });

  app.post('/v1/partner/orders/:id/status', { preHandler: partner }, async (req) => {
    const s = await approvedStore(req);
    const b = parse(statusBody, req.body);
    const o = await workflow.changeStatus({
      orderId: uuidParam(req.params.id, 'Order'), to: b.status, actor: req.user, actorKind: 'partner', storeId: s.id,
      reason: b.reason, trackingNumber: b.tracking_number, courierName: b.courier_name, ip: req.ip,
    });
    return { id: o.id, status: o.status };
  });

  // ---- SUNMI V2 devices ----
  app.post('/v1/partner/devices/pairing-code', { preHandler: partner, config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req) => {
    const s = await approvedStore(req);
    const code = randomToken(6).replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase().padEnd(8, 'X');
    await db.query(
      `INSERT INTO device_pairing_codes (code_hash, store_id, created_by, expires_at) VALUES ($1, $2, $3, now() + interval '10 minutes')`,
      [sha256(code), s.id, req.user.id],
    );
    return { code, expires_in: 600 };
  });

  app.get('/v1/partner/devices', { preHandler: partner }, async (req) => {
    const s = await myStore(req.user.id);
    if (!s) return { devices: [] };
    const { rows } = await db.query(
      `SELECT id, serial, model, label, last_seen_at, created_at FROM store_devices WHERE store_id = $1 AND revoked_at IS NULL ORDER BY created_at`,
      [s.id],
    );
    return { devices: rows };
  });

  app.delete('/v1/partner/devices/:id', { preHandler: partner }, async (req) => {
    const s = await myStore(req.user.id);
    const r = s && await db.query('UPDATE store_devices SET revoked_at = now() WHERE id = $1 AND store_id = $2 AND revoked_at IS NULL', [uuidParam(req.params.id, 'Device'), s.id]);
    if (!r?.rowCount) throw notFound('Device');
    await audit(db, { actor: req.user, action: 'device.revoked', entityType: 'device', entityId: req.params.id, ip: req.ip });
    return { ok: true };
  });
}

export const statusBody = z.object({
  status: z.enum(['confirmed', 'rejected', 'tailoring', 'quality_check', 'ready', 'shipping', 'delivered']),
  reason: z.string().trim().min(3).max(500).optional(),
  tracking_number: z.string().trim().max(80).optional(),
  courier_name: z.string().trim().max(80).optional(),
});

export async function loadStoreOrder(db, storeId, orderId) {
  const o = (await db.query(`SELECT * FROM orders WHERE id = $1 AND store_id = $2 AND status <> 'pending_payment'`, [orderId, storeId])).rows[0];
  if (!o) throw notFound('Order');
  const items = (await db.query(
    `SELECT i.*, p.fabric_type, p.color, p.collar_type, p.cuff_type FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = $1`,
    [o.id],
  )).rows;
  const measurements = o.measurement_profile_id
    ? (await db.query('SELECT source, thobe FROM measurement_profiles WHERE id = $1 AND deleted_at IS NULL', [o.measurement_profile_id])).rows[0]
    : null;
  const customer = (await db.query('SELECT full_name, phone FROM users WHERE id = $1', [o.customer_id])).rows[0];
  const view = storeOrderView(o, { items, measurements, customer });
  view.items = items.map((i) => ({ product_id: i.product_id, name: i.name, quantity: i.quantity, unit_price_halalas: i.unit_price_halalas, fabric_type: i.fabric_type, color: i.color, collar_type: i.collar_type, cuff_type: i.cuff_type }));
  return view;
}
