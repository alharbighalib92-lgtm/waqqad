// Support: complaints, return requests, measurement / payment / delivery problems.
// Users see only their own tickets; staff with support:read / support:manage see all.
import { z } from 'zod';
import { withTransaction } from '../../db/pool.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { parse, uuidParam, pagination } from '../../lib/validate.js';

const present = (t, messages) => ({
  id: t.id, number: t.number, category: t.category, subject: t.subject, order_id: t.order_id, status: t.status,
  created_at: t.created_at, updated_at: t.updated_at,
  ...(messages ? { messages: messages.map((m) => ({ id: m.id, from_staff: m.from_staff, body: m.body, created_at: m.created_at })) } : {}),
});

export async function supportRoutes(app, { db, notifier }) {
  const user = app.requireRole('customer', 'partner', 'mufassal');

  app.post('/v1/support/tickets', { preHandler: user, config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (req, reply) => {
    const b = parse(z.object({
      category: z.enum(['complaint', 'return', 'measurement', 'payment', 'delivery', 'account', 'other']),
      subject: z.string().trim().min(3).max(120),
      message: z.string().trim().min(5).max(4000),
      order_id: z.uuid().optional(),
    }), req.body);
    if (b.order_id) {
      const own = await db.query(
        `SELECT 1 FROM orders o LEFT JOIN stores s ON s.id = o.store_id WHERE o.id = $1 AND (o.customer_id = $2 OR s.owner_user_id = $2)`,
        [b.order_id, req.user.id],
      );
      if (!own.rowCount) throw badRequest('invalid_order', 'Order not found');
    }
    const t = await withTransaction(db, async (c) => {
      const row = (await c.query(
        `INSERT INTO support_tickets (user_id, category, subject, order_id) VALUES ($1, $2, $3, $4) RETURNING *`,
        [req.user.id, b.category, b.subject, b.order_id ?? null],
      )).rows[0];
      await c.query(`INSERT INTO support_messages (ticket_id, author_id, from_staff, body) VALUES ($1, $2, false, $3)`, [row.id, req.user.id, b.message]);
      return row;
    });
    notifier.notifyStaff('support:manage', 'admin_new_complaint', { number: t.number, subject: t.subject }, { ticket_id: t.id });
    return reply.code(201).send(present(t));
  });

  app.get('/v1/support/tickets', { preHandler: user }, async (req) => {
    const { rows } = await db.query('SELECT * FROM support_tickets WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100', [req.user.id]);
    return { tickets: rows.map((t) => present(t)) };
  });

  const loadTicket = async (id, userId) => {
    const t = (await db.query(`SELECT * FROM support_tickets WHERE id = $1 ${userId ? 'AND user_id = $2' : ''}`, userId ? [id, userId] : [id])).rows[0];
    if (!t) throw notFound('Ticket');
    return t;
  };
  const messagesOf = async (id) => (await db.query('SELECT * FROM support_messages WHERE ticket_id = $1 ORDER BY id', [id])).rows;

  app.get('/v1/support/tickets/:id', { preHandler: user }, async (req) => {
    const t = await loadTicket(uuidParam(req.params.id, 'Ticket'), req.user.id);
    return present(t, await messagesOf(t.id));
  });

  app.post('/v1/support/tickets/:id/messages', { preHandler: user, config: { rateLimit: { max: 30, timeWindow: '1 hour' } } }, async (req, reply) => {
    const { body } = parse(z.object({ body: z.string().trim().min(1).max(4000) }), req.body);
    const t = await loadTicket(uuidParam(req.params.id, 'Ticket'), req.user.id);
    if (t.status === 'closed') throw conflict('ticket_closed', 'This ticket is closed');
    await db.query(`INSERT INTO support_messages (ticket_id, author_id, from_staff, body) VALUES ($1, $2, false, $3)`, [t.id, req.user.id, body]);
    await db.query(`UPDATE support_tickets SET status = CASE WHEN status IN ('waiting_customer','resolved') THEN 'open' ELSE status END, updated_at = now() WHERE id = $1`, [t.id]);
    return reply.code(201).send({ ok: true });
  });

  // ---- Staff ----
  app.get('/v1/admin/support/tickets', { preHandler: app.requirePermission('support:read') }, async (req) => {
    const q = parse(pagination.extend({ status: z.string().max(30).optional(), category: z.string().max(30).optional() }), req.query);
    const { rows } = await db.query(
      `SELECT * FROM support_tickets WHERE ($1::text IS NULL OR status = $1) AND ($2::text IS NULL OR category = $2)
        ORDER BY created_at DESC LIMIT $3 OFFSET $4`,
      [q.status ?? null, q.category ?? null, q.limit, q.offset],
    );
    return { tickets: rows.map((t) => ({ ...present(t), user_id: t.user_id, assigned_to: t.assigned_to })) };
  });

  app.get('/v1/admin/support/tickets/:id', { preHandler: app.requirePermission('support:read') }, async (req) => {
    const t = await loadTicket(uuidParam(req.params.id, 'Ticket'));
    const u = (await db.query('SELECT id, role, full_name FROM users WHERE id = $1', [t.user_id])).rows[0];
    return { ...present(t, await messagesOf(t.id)), user: u, assigned_to: t.assigned_to };
  });

  app.post('/v1/admin/support/tickets/:id/reply', { preHandler: app.requirePermission('support:manage') }, async (req) => {
    const b = parse(z.object({ body: z.string().trim().min(1).max(4000), status: z.enum(['in_progress', 'waiting_customer', 'resolved', 'closed']).optional() }), req.body);
    const t = await loadTicket(uuidParam(req.params.id, 'Ticket'));
    await db.query(`INSERT INTO support_messages (ticket_id, author_id, from_staff, body) VALUES ($1, $2, true, $3)`, [t.id, req.user.id, b.body]);
    await db.query(`UPDATE support_tickets SET status = $2, assigned_to = COALESCE(assigned_to, $3), updated_at = now() WHERE id = $1`, [t.id, b.status ?? 'waiting_customer', req.user.id]);
    await audit(db, { actor: req.user, action: 'support.replied', entityType: 'ticket', entityId: t.id, ip: req.ip });
    return { ok: true };
  });
}
