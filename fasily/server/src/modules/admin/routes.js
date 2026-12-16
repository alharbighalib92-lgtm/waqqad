// Admin Dashboard and Super Admin.
//
// Every route checks a specific permission on the server. Staff see only what their
// permissions allow; full phone numbers need customers:pii; IBANs and national IDs are
// always masked; opening a document is audited. Staff management and platform settings
// belong to the super admin only, and staff never inherit super admin powers.
import { z } from 'zod';
import { withTransaction } from '../../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { parse, uuidParam, pagination } from '../../lib/validate.js';
import { PERMISSIONS, hasPermission, isPermission } from '../../lib/permissions.js';
import { maskIban, maskPhone, normalizeSaudiMobile } from '../../lib/secure.js';
import { SETTING_KEYS, getSettings } from '../../services/settings.js';
import { applicationDocuments } from '../verification/applicant.js';
import { presentStoreApplication } from '../partner/routes.js';
import { presentMufassalApplication, earningsBalance } from '../mufassal/routes.js';
import { presentOrder } from '../orders/routes.js';
import { presentMe } from '../auth/routes.js';
import { ACTIVE_STATUSES } from '../orders/workflow.js';

const decisionBody = z.object({
  status: z.enum(['under_review', 'approved', 'rejected', 'documents_required', 'suspended']),
  reason: z.string().trim().min(3).max(500).optional(),
});

export async function adminRoutes(app, { db, config, notifier, verification, workflow }) {
  const perm = (p) => app.requirePermission(p);
  const superAdmin = app.requireRole('super_admin');
  const phoneFor = (req, phone) => (hasPermission(req.user, 'customers:pii') ? phone : maskPhone(phone));

  // ---------------------------------------------------------------- Overview
  app.get('/v1/admin/overview', { preHandler: perm('dashboard:read') }, async () => {
    const r = (await db.query(`
      SELECT
        (SELECT count(*) FROM users WHERE role = 'customer')::int AS customers,
        (SELECT count(*) FROM stores WHERE status = 'approved')::int AS stores,
        (SELECT count(*) FROM mufassal_profiles WHERE status = 'approved')::int AS mufassals,
        (SELECT count(*) FROM orders WHERE paid_at IS NOT NULL)::int AS orders,
        (SELECT count(*) FROM orders WHERE status = ANY($1))::int AS active_orders,
        (SELECT COALESCE(sum(amount_halalas), 0) FROM ledger_entries WHERE account = 'platform_commission')::int AS commission_halalas,
        (SELECT COALESCE(sum(amount_halalas), 0) FROM ledger_entries)::int AS gross_sales_halalas,
        (SELECT count(*) FROM stores WHERE status IN ('pending','under_review'))::int
          + (SELECT count(*) FROM mufassal_profiles WHERE status IN ('pending','under_review'))::int AS pending_verifications,
        (SELECT count(*) FROM users WHERE status = 'suspended')::int
          + (SELECT count(*) FROM stores WHERE status = 'suspended')::int
          + (SELECT count(*) FROM mufassal_profiles WHERE status = 'suspended')::int AS suspended_accounts,
        (SELECT count(*) FROM support_tickets WHERE status IN ('open','in_progress'))::int AS open_tickets`,
    [ACTIVE_STATUSES])).rows[0];
    return {
      total_customers: r.customers,
      total_stores: r.stores,
      total_mufassals: r.mufassals,
      total_orders: r.orders,
      active_orders: r.active_orders,
      total_revenue_halalas: r.gross_sales_halalas,   // paid sales incl. VAT, net of refunds
      fasily_commission_halalas: r.commission_halalas,
      pending_verifications: r.pending_verifications,
      suspended_accounts: r.suspended_accounts,
      open_support_tickets: r.open_tickets,
    };
  });

  // ---------------------------------------------------------------- Customers / users
  app.get('/v1/admin/customers', { preHandler: perm('customers:read') }, async (req) => {
    const q = parse(pagination.extend({ q: z.string().trim().max(60).optional(), status: z.enum(['active', 'suspended']).optional() }), req.query);
    const phone = q.q ? normalizeSaudiMobile(q.q) : null;
    const { rows } = await db.query(
      `SELECT u.id, u.full_name, u.phone, u.status, u.created_at,
              (SELECT count(*) FROM orders o WHERE o.customer_id = u.id AND o.paid_at IS NOT NULL)::int AS orders
         FROM users u
        WHERE u.role = 'customer' AND ($1::text IS NULL OR u.status = $1)
          AND ($2::text IS NULL OR u.full_name ILIKE '%' || $2 || '%' OR u.id::text = $2 OR u.phone = $3)
        ORDER BY u.created_at DESC LIMIT $4 OFFSET $5`,
      [q.status ?? null, q.q || null, phone, q.limit, q.offset],
    );
    return { customers: rows.map((u) => ({ ...u, phone: phoneFor(req, u.phone) })) };
  });

  app.get('/v1/admin/customers/:id', { preHandler: perm('customers:read') }, async (req) => {
    const u = (await db.query(`SELECT * FROM users WHERE id = $1 AND role = 'customer'`, [uuidParam(req.params.id, 'Customer')])).rows[0];
    if (!u) throw notFound('Customer');
    const orders = (await db.query('SELECT * FROM orders WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 50', [u.id])).rows;
    const tickets = (await db.query('SELECT id, number, category, subject, status, created_at FROM support_tickets WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [u.id])).rows;
    return {
      id: u.id, full_name: u.full_name, phone: phoneFor(req, u.phone),
      email: hasPermission(req.user, 'customers:pii') ? u.email : undefined,
      status: u.status, suspended_reason: u.suspended_reason, created_at: u.created_at,
      orders: orders.map((o) => presentOrder(o)), tickets,
    };
  });

  // Staff with users:suspend can suspend customers, partners and Al-Mufassal accounts.
  // Staff accounts are managed by the super admin only.
  app.post('/v1/admin/users/:id/suspend', { preHandler: perm('users:suspend') }, async (req) => {
    const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(500) }), req.body);
    const id = uuidParam(req.params.id, 'User');
    return withTransaction(db, async (c) => {
      const u = (await c.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!u) throw notFound('User');
      if (['admin', 'super_admin'].includes(u.role)) throw forbidden('Staff accounts are managed by the super admin');
      await c.query(`UPDATE users SET status = 'suspended', suspended_reason = $2, updated_at = now() WHERE id = $1`, [id, reason]);
      await c.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [id]);
      if (u.role === 'mufassal') await c.query('UPDATE mufassal_profiles SET online = false WHERE user_id = $1', [id]);
      await audit(c, { actor: req.user, action: 'user.suspended', entityType: 'user', entityId: id, details: { reason }, ip: req.ip });
      return { status: 'suspended' };
    });
  });

  app.post('/v1/admin/users/:id/reactivate', { preHandler: perm('users:suspend') }, async (req) => {
    const id = uuidParam(req.params.id, 'User');
    const u = (await db.query('SELECT role FROM users WHERE id = $1', [id])).rows[0];
    if (!u) throw notFound('User');
    if (['admin', 'super_admin'].includes(u.role)) throw forbidden('Staff accounts are managed by the super admin');
    await db.query(`UPDATE users SET status = 'active', suspended_reason = NULL, updated_at = now() WHERE id = $1`, [id]);
    await audit(db, { actor: req.user, action: 'user.reactivated', entityType: 'user', entityId: id, ip: req.ip });
    return { status: 'active' };
  });

  // ---------------------------------------------------------------- Partners & Al-Mufassal
  const listApplications = (type) => async (req) => {
    const q = parse(pagination.extend({ status: z.string().max(30).optional(), q: z.string().trim().max(60).optional() }), req.query);
    if (type === 'store') {
      const { rows } = await db.query(
        `SELECT * FROM stores WHERE ($1::text IS NULL OR status = $1) AND ($2::text IS NULL OR name ILIKE '%' || $2 || '%' OR cr_number = $2)
          ORDER BY submitted_at DESC NULLS LAST LIMIT $3 OFFSET $4`,
        [q.status ?? null, q.q || null, q.limit, q.offset],
      );
      return { partners: rows.map((s) => presentStoreApplication(s)) };
    }
    const { rows } = await db.query(
      `SELECT p.*, u.full_name, u.phone FROM mufassal_profiles p JOIN users u ON u.id = p.user_id
        WHERE ($1::text IS NULL OR p.status = $1) AND ($2::text IS NULL OR u.full_name ILIKE '%' || $2 || '%')
        ORDER BY p.submitted_at DESC LIMIT $3 OFFSET $4`,
      [q.status ?? null, q.q || null, q.limit, q.offset],
    );
    return { mufassals: rows.map((p) => ({ user_id: p.user_id, ...presentMufassalApplication(p, { user: p }), phone: phoneFor(req, p.phone) })) };
  };

  const applicationDetail = (type) => async (req) => {
    const id = uuidParam(req.params.id, type === 'store' ? 'Store' : 'Al-Mufassal');
    const s = await verification.loadSubject(db, type, id);
    const checks = await verification.checksOf(db, type, id);
    const documents = await applicationDocuments(db, type, id);
    const risk = (await db.query(`SELECT id, kind, details, resolved_at, created_at FROM risk_flags WHERE subject_type = $1 AND subject_id = $2 ORDER BY created_at DESC`, [type, id])).rows;
    const owner = (await db.query('SELECT id, full_name, phone, email, email_verified_at, status FROM users WHERE id = $1', [s.owner_id])).rows[0];
    const blockers = await verification.approvalBlockers(db, type, s);
    const base = type === 'store' ? presentStoreApplication(s) : { user_id: s.user_id, ...presentMufassalApplication(s, { user: owner }) };
    const extra = type === 'store'
      ? { performance: (await db.query(
          `SELECT count(*) FILTER (WHERE paid_at IS NOT NULL)::int AS orders, count(*) FILTER (WHERE status = 'delivered')::int AS delivered,
                  count(*) FILTER (WHERE status = 'rejected')::int AS rejected,
                  (SELECT avg(rating) FROM reviews WHERE store_id = $1 AND NOT hidden) AS rating
             FROM orders WHERE store_id = $1`, [id])).rows[0] }
      : { earnings: await earningsBalance(db, id) };
    return {
      ...base,
      owner: { id: owner.id, full_name: owner.full_name, phone: phoneFor(req, owner.phone), email: owner.email, email_verified: Boolean(owner.email_verified_at), account_status: owner.status },
      checks: checks.map((c) => ({ id: c.id, check: c.check_type, status: c.status, method: c.method, note: c.note, checked_by: c.checked_by, checked_at: c.checked_at })),
      documents,
      risk_flags: risk,
      approval_blockers: blockers,
      ...extra,
    };
  };

  const decide = (type) => async (req) => {
    const b = parse(decisionBody, req.body);
    return verification.decide(req.user, type, uuidParam(req.params.id, type === 'store' ? 'Store' : 'Al-Mufassal'), b, req.ip);
  };

  app.get('/v1/admin/partners', { preHandler: perm('partners:read') }, listApplications('store'));
  app.get('/v1/admin/partners/:id', { preHandler: perm('partners:read') }, applicationDetail('store'));
  app.post('/v1/admin/partners/:id/decision', { preHandler: perm('partners:review') }, decide('store'));
  app.get('/v1/admin/mufassals', { preHandler: perm('mufassal:read') }, listApplications('mufassal'));
  app.get('/v1/admin/mufassals/:id', { preHandler: perm('mufassal:read') }, applicationDetail('mufassal'));
  app.post('/v1/admin/mufassals/:id/decision', { preHandler: perm('mufassal:review') }, decide('mufassal'));

  // ---------------------------------------------------------------- Verification
  app.get('/v1/admin/verifications', { preHandler: perm('verifications:review') }, async (req) => {
    const q = parse(pagination.extend({ status: z.enum(['pending', 'passed', 'failed']).default('pending') }), req.query);
    const { rows } = await db.query(
      `SELECT v.id, v.subject_type, v.subject_id, v.check_type, v.status, v.created_at,
              COALESCE(s.name, u.full_name) AS subject_name
         FROM verification_checks v
         LEFT JOIN stores s ON v.subject_type = 'store' AND s.id = v.subject_id
         LEFT JOIN users u ON v.subject_type = 'mufassal' AND u.id = v.subject_id
        WHERE v.status = $1 AND v.check_type NOT IN ('phone','email')
        ORDER BY v.created_at LIMIT $2 OFFSET $3`,
      [q.status, q.limit, q.offset],
    );
    return { checks: rows };
  });

  // The note must say what was checked and where (e.g. "Wathq: CR active, expiry 2027-03-01,
  // name matches"). Uploading a picture or typing a number is never enough on its own.
  app.post('/v1/admin/verifications/:id', { preHandler: perm('verifications:review') }, async (req) => {
    const b = parse(z.object({
      result: z.enum(['passed', 'failed']),
      note: z.string().trim().min(10).max(1000),
      evidence: z.record(z.string(), z.union([z.string().max(300), z.number(), z.boolean()])).optional(),
    }), req.body);
    const ch = await verification.recordCheck(req.user, uuidParam(req.params.id, 'Verification check'), b, req.ip);
    return { id: ch.id, check: ch.check_type, status: ch.status };
  });

  app.post('/v1/admin/risk-flags/:id/resolve', { preHandler: perm('verifications:review') }, async (req) => {
    const { note } = parse(z.object({ note: z.string().trim().min(10).max(1000) }), req.body);
    const r = await db.query(
      `UPDATE risk_flags SET resolved_by = $2, resolved_at = now(), details = details || jsonb_build_object('resolution', $3::text)
        WHERE id = $1 AND resolved_at IS NULL RETURNING subject_type, subject_id, kind`,
      [uuidParam(req.params.id, 'Risk flag'), req.user.id, note],
    );
    if (!r.rowCount) throw notFound('Risk flag');
    await audit(db, { actor: req.user, action: 'risk_flag.resolved', entityType: r.rows[0].subject_type, entityId: r.rows[0].subject_id, details: { kind: r.rows[0].kind, note }, ip: req.ip });
    return { ok: true };
  });

  // ---------------------------------------------------------------- Orders
  app.get('/v1/admin/orders', { preHandler: perm('orders:read') }, async (req) => {
    const q = parse(pagination.extend({ status: z.string().max(30).optional(), store_id: z.uuid().optional(), number: z.coerce.number().int().optional() }), req.query);
    const { rows } = await db.query(
      `SELECT o.*, s.name AS store_name, split_part(u.full_name, ' ', 1) AS customer_first_name FROM orders o
         JOIN stores s ON s.id = o.store_id JOIN users u ON u.id = o.customer_id
        WHERE ($1::text IS NULL OR o.status = $1) AND ($2::uuid IS NULL OR o.store_id = $2) AND ($3::bigint IS NULL OR o.number = $3)
        ORDER BY o.created_at DESC LIMIT $4 OFFSET $5`,
      [q.status ?? null, q.store_id ?? null, q.number ?? null, q.limit, q.offset],
    );
    return { orders: rows.map((o) => ({ ...presentOrder(o, { store: { id: o.store_id, name: o.store_name } }), customer_first_name: o.customer_first_name })) };
  });

  app.get('/v1/admin/orders/:id', { preHandler: perm('orders:read') }, async (req) => {
    const o = (await db.query('SELECT * FROM orders WHERE id = $1', [uuidParam(req.params.id, 'Order')])).rows[0];
    if (!o) throw notFound('Order');
    const [items, history, payments, store, customer] = await Promise.all([
      db.query('SELECT * FROM order_items WHERE order_id = $1', [o.id]),
      db.query('SELECT * FROM order_status_history WHERE order_id = $1 ORDER BY id', [o.id]),
      db.query('SELECT id, provider, status, amount_halalas, refunded_halalas, method, created_at, paid_at FROM payments WHERE order_id = $1 ORDER BY created_at', [o.id]),
      db.query('SELECT id, name, status FROM stores WHERE id = $1', [o.store_id]),
      db.query('SELECT id, full_name, phone FROM users WHERE id = $1', [o.customer_id]),
    ]);
    const mp = o.measurement_profile_id ? (await db.query('SELECT id, source, input FROM measurement_profiles WHERE id = $1', [o.measurement_profile_id])).rows[0] : null;
    return {
      ...presentOrder(o, { items: items.rows, store: store.rows[0] }),
      history: history.rows.map((h) => ({ from: h.from_status, to: h.to_status, by: h.actor_kind, actor_user_id: h.actor_user_id, note: h.note, at: h.created_at })),
      customer: { id: customer.rows[0].id, full_name: customer.rows[0].full_name, phone: phoneFor(req, customer.rows[0].phone) },
      measurements: mp ? { id: mp.id, source: mp.source, mufassal_id: mp.input?.mufassal_id ?? null } : null,
      payment_status: payments.rows.some((p) => ['paid', 'captured'].includes(p.status)) ? 'paid' : (payments.rows.at(-1)?.status ?? 'none'),
      payments: hasPermission(req.user, 'payments:read') ? payments.rows : undefined,
    };
  });

  app.post('/v1/admin/orders/:id/status', { preHandler: perm('orders:manage') }, async (req) => {
    const b = parse(z.object({
      status: z.enum(['confirmed', 'tailoring', 'quality_check', 'ready', 'shipping', 'delivered', 'cancelled']),
      reason: z.string().trim().min(3).max(500).optional(),
      tracking_number: z.string().trim().max(80).optional(),
      courier_name: z.string().trim().max(80).optional(),
    }), req.body);
    const o = await workflow.changeStatus({
      orderId: uuidParam(req.params.id, 'Order'), to: b.status, actor: req.user, actorKind: 'admin',
      reason: b.reason, trackingNumber: b.tracking_number, courierName: b.courier_name, ip: req.ip,
    });
    return { id: o.id, status: o.status };
  });

  // ---------------------------------------------------------------- Finance
  app.get('/v1/admin/finance/summary', { preHandler: perm('finance:read') }, async (req) => {
    const q = parse(z.object({ from: z.iso.date().optional(), to: z.iso.date().optional() }), req.query);
    const range = [q.from ?? '1970-01-01', q.to ?? '9999-12-31'];
    const l = (await db.query(
      `SELECT account, entry_type, COALESCE(sum(amount_halalas), 0)::int AS total FROM ledger_entries
        WHERE created_at::date BETWEEN $1 AND $2 GROUP BY account, entry_type`,
      range,
    )).rows;
    const sum = (account, type) => l.filter((r) => (!account || r.account === account) && (!type || r.entry_type === type)).reduce((a, r) => a + r.total, 0);
    const payouts = (await db.query(
      `SELECT payee_type, entry_type, COALESCE(sum(amount_halalas), 0)::int AS total FROM payout_entries
        WHERE created_at::date BETWEEN $1 AND $2 GROUP BY payee_type, entry_type`,
      range,
    )).rows;
    const p = (type, entry) => payouts.filter((r) => r.payee_type === type && r.entry_type === entry).reduce((a, r) => a + r.total, 0);
    const pay = (await db.query(
      `SELECT status, count(*)::int AS n FROM payments WHERE created_at::date BETWEEN $1 AND $2 GROUP BY status`,
      range,
    )).rows;
    const refunds = (await db.query(
      `SELECT count(*)::int AS n, COALESCE(sum(amount_halalas), 0)::int AS total FROM payment_refunds WHERE status = 'succeeded' AND created_at::date BETWEEN $1 AND $2`,
      range,
    )).rows[0];
    const storeEarned = sum('store_payable');
    return {
      from: q.from ?? null,
      to: q.to ?? null,
      gross_sales_halalas: sum(null, 'sale'),
      refunds_halalas: -sum(null, 'refund'),
      net_sales_halalas: sum(),
      fasily_commission_halalas: sum('platform_commission'),
      vat_collected_halalas: sum('vat_payable'),
      store_payables: { earned_halalas: storeEarned, transferred_halalas: -p('store', 'transfer') },
      mufassal_payables: { earned_halalas: p('mufassal', 'earning') + p('mufassal', 'adjustment'), transferred_halalas: -p('mufassal', 'transfer') },
      payments_by_status: Object.fromEntries(pay.map((r) => [r.status, r.n])),
      refunds: { count: refunds.n, total_halalas: refunds.total },
    };
  });

  // Who is owed how much right now.
  app.get('/v1/admin/finance/payables', { preHandler: perm('finance:read') }, async (req) => {
    const { type } = parse(z.object({ type: z.enum(['store', 'mufassal']) }), req.query);
    if (type === 'store') {
      const { rows } = await db.query(
        `SELECT s.id AS payee_id, s.name, s.bank_name, s.iban_last4,
                COALESCE((SELECT sum(amount_halalas) FROM ledger_entries WHERE store_id = s.id AND account = 'store_payable'), 0)::int AS earned,
                COALESCE((SELECT -sum(amount_halalas) FROM payout_entries WHERE payee_type = 'store' AND payee_id = s.id AND entry_type = 'transfer'), 0)::int AS transferred
           FROM stores s WHERE s.status IN ('approved','suspended','documents_required') ORDER BY s.name`,
      );
      return { payables: rows.map((r) => ({ payee_id: r.payee_id, name: r.name, bank_name: r.bank_name, iban: maskIban(r.iban_last4), earned_halalas: r.earned, transferred_halalas: r.transferred, due_halalas: r.earned - r.transferred })) };
    }
    const { rows } = await db.query(
      `SELECT p.user_id AS payee_id, u.full_name AS name, p.bank_name, p.iban_last4 FROM mufassal_profiles p JOIN users u ON u.id = p.user_id ORDER BY u.full_name`,
    );
    const out = [];
    for (const r of rows) out.push({ payee_id: r.payee_id, name: r.name, bank_name: r.bank_name, iban: maskIban(r.iban_last4), ...(await earningsBalance(db, r.payee_id)) });
    return { payables: out };
  });

  // Records a bank transfer that finance made (with the bank reference). Never more than is due.
  app.post('/v1/admin/payouts', { preHandler: perm('finance:payout') }, async (req, reply) => {
    const b = parse(z.object({
      payee_type: z.enum(['store', 'mufassal']),
      payee_id: z.uuid(),
      amount_halalas: z.number().int().positive(),
      bank_reference: z.string().trim().min(4).max(80),
      note: z.string().trim().max(300).optional(),
    }), req.body);
    const result = await withTransaction(db, async (c) => {
      // Serialise payouts per payee.
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`payout:${b.payee_type}:${b.payee_id}`]);
      let earned;
      let notifyUser = null;
      if (b.payee_type === 'store') {
        const s = (await c.query('SELECT id, owner_user_id FROM stores WHERE id = $1', [b.payee_id])).rows[0];
        if (!s) throw notFound('Store');
        earned = (await c.query(`SELECT COALESCE(sum(amount_halalas), 0)::int AS v FROM ledger_entries WHERE store_id = $1 AND account = 'store_payable'`, [s.id])).rows[0].v;
      } else {
        const m = (await c.query('SELECT user_id FROM mufassal_profiles WHERE user_id = $1', [b.payee_id])).rows[0];
        if (!m) throw notFound('Al-Mufassal');
        earned = (await c.query(`SELECT COALESCE(sum(amount_halalas), 0)::int AS v FROM payout_entries WHERE payee_type = 'mufassal' AND payee_id = $1 AND entry_type IN ('earning','adjustment')`, [m.user_id])).rows[0].v;
        notifyUser = m.user_id;
      }
      const transferred = (await c.query(`SELECT COALESCE(-sum(amount_halalas), 0)::int AS v FROM payout_entries WHERE payee_type = $1 AND payee_id = $2 AND entry_type = 'transfer'`, [b.payee_type, b.payee_id])).rows[0].v;
      const due = earned - transferred;
      if (b.amount_halalas > due) throw badRequest('amount_too_large', `At most ${due} halalas are due`);
      const ins = await c.query(
        `INSERT INTO payout_entries (payee_type, payee_id, entry_type, amount_halalas, reference_type, reference_id, bank_reference, note, created_by)
         VALUES ($1, $2, 'transfer', $3, 'bank_transfer', $4, $4, $5, $6) ON CONFLICT DO NOTHING RETURNING id`,
        [b.payee_type, b.payee_id, -b.amount_halalas, b.bank_reference, b.note ?? null, req.user.id],
      );
      if (!ins.rowCount) throw conflict('duplicate_reference', 'This bank reference was already recorded');
      await audit(c, { actor: req.user, action: 'payout.recorded', entityType: b.payee_type, entityId: b.payee_id, details: { amount: b.amount_halalas, bank_reference: b.bank_reference }, ip: req.ip });
      return { id: ins.rows[0].id, due_after_halalas: due - b.amount_halalas, notifyUser };
    });
    if (result.notifyUser) notifier.notify(result.notifyUser, 'mufassal_payout', { amount: (b.amount_halalas / 100).toFixed(2) }, {});
    return reply.code(201).send({ id: result.id, due_after_halalas: result.due_after_halalas });
  });

  // ---------------------------------------------------------------- Marketing & reviews
  app.post('/v1/admin/stores/:id/featured', { preHandler: perm('marketing:manage') }, async (req) => {
    const { until } = parse(z.object({ until: z.iso.datetime({ offset: true }).nullable() }), req.body);
    const r = await db.query(`UPDATE stores SET featured_until = $2, updated_at = now() WHERE id = $1 AND status = 'approved'`, [uuidParam(req.params.id, 'Store'), until]);
    if (!r.rowCount) throw notFound('Store');
    await audit(db, { actor: req.user, action: 'store.featured', entityType: 'store', entityId: req.params.id, details: { until }, ip: req.ip });
    return { featured_until: until };
  });

  app.post('/v1/admin/reviews/:id/visibility', { preHandler: perm('reviews:moderate') }, async (req) => {
    const { hidden } = parse(z.object({ hidden: z.boolean() }), req.body);
    const r = await db.query('UPDATE reviews SET hidden = $2 WHERE id = $1', [uuidParam(req.params.id, 'Review'), hidden]);
    if (!r.rowCount) throw notFound('Review');
    await audit(db, { actor: req.user, action: hidden ? 'review.hidden' : 'review.shown', entityType: 'review', entityId: req.params.id, ip: req.ip });
    return { hidden };
  });

  // ---------------------------------------------------------------- Audit logs
  app.get('/v1/admin/audit-logs', { preHandler: perm('audit:read') }, async (req) => {
    const q = parse(pagination.extend({
      entity_type: z.string().max(40).optional(), entity_id: z.string().max(80).optional(),
      actor_user_id: z.uuid().optional(), action: z.string().max(80).optional(),
    }), req.query);
    const { rows } = await db.query(
      `SELECT * FROM audit_logs WHERE ($1::text IS NULL OR entity_type = $1) AND ($2::text IS NULL OR entity_id = $2)
          AND ($3::uuid IS NULL OR actor_user_id = $3) AND ($4::text IS NULL OR action = $4)
        ORDER BY id DESC LIMIT $5 OFFSET $6`,
      [q.entity_type ?? null, q.entity_id ?? null, q.actor_user_id ?? null, q.action ?? null, q.limit, q.offset],
    );
    return { logs: rows };
  });

  // ---------------------------------------------------------------- Super Admin: staff
  app.get('/v1/admin/permissions', { preHandler: superAdmin }, async () => ({ permissions: PERMISSIONS }));

  app.get('/v1/admin/staff', { preHandler: superAdmin }, async () => {
    const { rows } = await db.query(`SELECT * FROM users WHERE role IN ('admin','super_admin') ORDER BY created_at`);
    return { staff: rows.map((u) => ({ ...presentMe(u), permissions: u.role === 'admin' ? u.permissions : ['*'], created_at: u.created_at })) };
  });

  const permissionsField = z.array(z.string()).max(50).refine((ps) => ps.every(isPermission), 'Unknown permission').transform((ps) => [...new Set(ps)]);

  // Creates an admin staff account; the person signs in with OTP on that phone number.
  app.post('/v1/admin/staff', { preHandler: superAdmin }, async (req, reply) => {
    const b = parse(z.object({ phone: z.string().max(20), full_name: z.string().trim().min(5).max(100), permissions: permissionsField }), req.body);
    const phone = normalizeSaudiMobile(b.phone);
    if (!phone) throw badRequest('invalid_phone', 'Enter a Saudi mobile number');
    const exists = await db.query('SELECT 1 FROM users WHERE phone = $1', [phone]);
    if (exists.rowCount) throw conflict('account_exists', 'This number already has an account');
    // phone_verified_at stays NULL until they sign in with OTP; the login sets it.
    const u = (await db.query(
      `INSERT INTO users (role, full_name, phone, permissions, created_by) VALUES ('admin', $1, $2, $3, $4) RETURNING *`,
      [b.full_name, phone, b.permissions, req.user.id],
    )).rows[0];
    await audit(db, { actor: req.user, action: 'staff.created', entityType: 'user', entityId: u.id, details: { permissions: b.permissions }, ip: req.ip });
    return reply.code(201).send({ ...presentMe(u), permissions: u.permissions });
  });

  app.patch('/v1/admin/staff/:id', { preHandler: superAdmin }, async (req) => {
    const b = parse(z.object({ permissions: permissionsField }), req.body);
    const u = (await db.query(`UPDATE users SET permissions = $2, updated_at = now() WHERE id = $1 AND role = 'admin' RETURNING *`, [uuidParam(req.params.id, 'Staff member'), b.permissions])).rows[0];
    if (!u) throw notFound('Staff member');
    await audit(db, { actor: req.user, action: 'staff.permissions_changed', entityType: 'user', entityId: u.id, details: { permissions: b.permissions }, ip: req.ip });
    return { ...presentMe(u), permissions: u.permissions };
  });

  const setStaffStatus = (suspend) => async (req) => {
    const id = uuidParam(req.params.id, 'Staff member');
    if (id === req.user.id) throw forbidden('You cannot change your own account here');
    const u = (await db.query(
      `UPDATE users SET status = $2, updated_at = now() WHERE id = $1 AND role = 'admin' RETURNING id`,
      [id, suspend ? 'suspended' : 'active'],
    )).rows[0];
    if (!u) throw notFound('Staff member');
    if (suspend) await db.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [id]);
    await audit(db, { actor: req.user, action: suspend ? 'staff.suspended' : 'staff.reactivated', entityType: 'user', entityId: id, ip: req.ip });
    return { status: suspend ? 'suspended' : 'active' };
  };
  app.post('/v1/admin/staff/:id/suspend', { preHandler: superAdmin }, setStaffStatus(true));
  app.post('/v1/admin/staff/:id/reactivate', { preHandler: superAdmin }, setStaffStatus(false));

  // ---------------------------------------------------------------- Super Admin: settings
  app.get('/v1/admin/settings', { preHandler: superAdmin }, async () => getSettings(db, config));

  app.put('/v1/admin/settings', { preHandler: superAdmin }, async (req) => {
    const b = parse(z.object({
      commission_bps: z.number().int().min(0).max(5000).optional(),
      mufassal_payout_halalas: z.number().int().min(0).max(100_000).optional(),
      mufassal_radius_km: z.number().positive().max(100).optional(),
    }).refine((v) => Object.keys(v).length > 0, 'Nothing to update'), req.body);
    const before = await getSettings(db, config);
    for (const key of SETTING_KEYS) {
      if (b[key] === undefined) continue;
      await db.query(
        `INSERT INTO platform_settings (key, value, updated_by, updated_at) VALUES ($1, $2, $3, now())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [key, JSON.stringify(b[key]), req.user.id],
      );
    }
    const after = await getSettings(db, config);
    await audit(db, { actor: req.user, action: 'settings.changed', entityType: 'settings', entityId: 'platform', details: { before, after }, ip: req.ip });
    return after;
  });
}
