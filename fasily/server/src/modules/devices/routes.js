// SUNMI V2 store devices. Pairing: the store owner creates a one-time code in the Partner
// app (valid 10 minutes); the device exchanges it for a device token. The device can read
// and update its own store's orders, poll for new events and print receipts. Revoking the
// device (or suspending the store) cuts it off immediately.
import { z } from 'zod';
import { withTransaction } from '../../db/pool.js';
import { conflict, notFound, unauthorized } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { maskPhone, randomToken, sha256 } from '../../lib/secure.js';
import { parse, uuidParam } from '../../lib/validate.js';
import { loadStoreOrder, statusBody } from '../partner/routes.js';
import { presentOrder } from '../orders/routes.js';
import { buildReceipt } from './receipt.js';

export async function deviceRoutes(app, { db, workflow }) {
  const device = app.authenticateDevice;

  app.post('/v1/devices/pair', { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const b = parse(z.object({
      code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{8}$/),
      serial: z.string().trim().min(4).max(64),
      model: z.string().trim().min(2).max(40),
      label: z.string().trim().max(40).optional(),
    }), req.body);
    const result = await withTransaction(db, async (c) => {
      const pc = (await c.query(
        `SELECT p.*, s.status AS store_status, s.name AS store_name FROM device_pairing_codes p JOIN stores s ON s.id = p.store_id
          WHERE p.code_hash = $1 AND p.used_at IS NULL AND p.expires_at > now() FOR UPDATE OF p`,
        [sha256(b.code)],
      )).rows[0];
      if (!pc || pc.store_status !== 'approved') throw unauthorized('The pairing code is invalid or expired');
      await c.query('UPDATE device_pairing_codes SET used_at = now() WHERE code_hash = $1', [pc.code_hash]);
      // Re-pairing the same device replaces its old token.
      await c.query('UPDATE store_devices SET revoked_at = now() WHERE store_id = $1 AND serial = $2 AND revoked_at IS NULL', [pc.store_id, b.serial]);
      const token = randomToken(32);
      const d = (await c.query(
        `INSERT INTO store_devices (store_id, serial, model, label, token_hash, paired_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [pc.store_id, b.serial, b.model, b.label ?? null, sha256(token), pc.created_by],
      )).rows[0];
      await audit(c, { actor: { id: pc.created_by, role: 'partner' }, action: 'device.paired', entityType: 'device', entityId: d.id, details: { serial: b.serial, model: b.model }, ip: req.ip });
      return { device_id: d.id, device_token: token, store: { id: pc.store_id, name: pc.store_name } };
    });
    return reply.code(201).send(result);
  });

  app.post('/v1/device/logout', { preHandler: device }, async (req) => {
    await db.query('UPDATE store_devices SET revoked_at = now() WHERE id = $1', [req.device.id]);
    return { ok: true };
  });

  app.get('/v1/device/me', { preHandler: device }, async (req) => {
    const s = (await db.query('SELECT id, name FROM stores WHERE id = $1', [req.device.store_id])).rows[0];
    return { device_id: req.device.id, serial: req.device.serial, store: s };
  });

  // New events since `after` (an event id). Poll every 10–15 seconds; new paid orders
  // arrive as status "new".
  app.get('/v1/device/feed', { preHandler: device, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const q = parse(z.object({ after: z.coerce.number().int().min(0).default(0) }), req.query);
    const { rows } = await db.query(
      `SELECT h.id, h.order_id, o.number, h.from_status, h.to_status, h.created_at FROM order_status_history h JOIN orders o ON o.id = h.order_id
        WHERE o.store_id = $1 AND h.id > $2 AND h.to_status <> 'pending_payment' ORDER BY h.id LIMIT 100`,
      [req.device.store_id, q.after],
    );
    const last = rows.length ? rows.at(-1).id : q.after;
    return { events: rows.map((r) => ({ id: r.id, order_id: r.order_id, order_number: r.number, status: r.to_status, previous_status: r.from_status, at: r.created_at })), next_after: last };
  });

  app.get('/v1/device/orders', { preHandler: device }, async (req) => {
    const q = parse(z.object({ status: z.string().max(30).optional() }), req.query);
    const { rows } = await db.query(
      `SELECT * FROM orders WHERE store_id = $1 AND status <> 'pending_payment' AND ($2::text IS NULL OR status = $2) ORDER BY created_at DESC LIMIT 100`,
      [req.device.store_id, q.status ?? null],
    );
    return { orders: rows.map((o) => ({ ...presentOrder(o), delivery_address: { city: o.delivery_address?.city } })) };
  });

  // Shared store device: customer name is shown, the phone is masked.
  const deviceView = async (req) => {
    const v = await loadStoreOrder(db, req.device.store_id, uuidParam(req.params.id, 'Order'));
    if (v.customer) v.customer.phone = maskPhone(v.customer.phone);
    return v;
  };

  app.get('/v1/device/orders/:id', { preHandler: device }, deviceView);

  app.post('/v1/device/orders/:id/status', { preHandler: device }, async (req) => {
    const b = parse(statusBody, req.body);
    const o = await workflow.changeStatus({
      orderId: uuidParam(req.params.id, 'Order'), to: b.status, actor: { id: null, role: 'store_device' }, actorKind: 'device',
      storeId: req.device.store_id, reason: b.reason, trackingNumber: b.tracking_number, courierName: b.courier_name, ip: req.ip,
    });
    return { id: o.id, status: o.status };
  });

  app.get('/v1/device/orders/:id/receipt', { preHandler: device }, async (req) => {
    const { type } = parse(z.object({ type: z.enum(['store', 'customer']).default('store') }), req.query);
    const o = (await db.query(`SELECT * FROM orders WHERE id = $1 AND store_id = $2 AND paid_at IS NOT NULL`, [uuidParam(req.params.id, 'Order'), req.device.store_id])).rows[0];
    if (!o) throw notFound('Order');
    if (['refunded', 'cancelled', 'rejected'].includes(o.status) && type === 'customer') throw conflict('order_closed', 'This order was cancelled or refunded');
    const store = (await db.query('SELECT name, trade_name, vat_number FROM stores WHERE id = $1', [o.store_id])).rows[0];
    const items = (await db.query(
      `SELECT i.*, p.fabric_type, p.color, p.collar_type, p.cuff_type FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = $1`,
      [o.id],
    )).rows;
    const measurements = o.measurement_profile_id ? (await db.query('SELECT thobe FROM measurement_profiles WHERE id = $1 AND deleted_at IS NULL', [o.measurement_profile_id])).rows[0] : null;
    const cust = (await db.query('SELECT full_name FROM users WHERE id = $1', [o.customer_id])).rows[0];
    await audit(db, { actor: { id: null, role: 'store_device' }, action: 'receipt.printed', entityType: 'order', entityId: o.id, details: { type, device: req.device.id } });
    return buildReceipt(type, { order: o, store, items, measurements, customerName: cust?.full_name });
  });
}
