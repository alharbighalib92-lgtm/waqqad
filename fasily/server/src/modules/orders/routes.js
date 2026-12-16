// Customer orders. Prices always come from the database, never from the client; the
// commission rate and the delivery address are snapshotted on the order.
import { z } from 'zod';
import { withTransaction } from '../../db/pool.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { priceOrder } from '../../lib/money.js';
import { audit } from '../../lib/audit.js';
import { parse, uuidParam } from '../../lib/validate.js';
import { getSettings } from '../../services/settings.js';

const createOrder = z.object({
  store_id: z.uuid(),
  address_id: z.uuid(),
  measurement_profile_id: z.uuid().optional(),
  notes: z.string().max(500).optional(),
  items: z.array(z.object({ product_id: z.uuid(), quantity: z.number().int().min(1).max(20) })).min(1).max(20),
});

export const addressSnapshot = (a) => ({
  city: a.city, district: a.district, street: a.street, building_no: a.building_no, postal_code: a.postal_code,
  additional_no: a.additional_no, short_address: a.short_address, details: a.details, lat: a.lat, lng: a.lng,
});

export function presentOrder(o, { items, history, store } = {}) {
  return {
    id: o.id,
    number: o.number,
    status: o.status,
    store_id: o.store_id,
    ...(store ? { store: { id: store.id, name: store.name } } : {}),
    measurement_profile_id: o.measurement_profile_id,
    subtotal_halalas: o.subtotal_halalas,
    vat_halalas: o.vat_halalas,
    total_halalas: o.total_halalas,
    currency: o.currency,
    delivery_address: o.delivery_address,
    notes: o.customer_notes,
    rejection_reason: o.rejection_reason,
    courier_name: o.courier_name,
    tracking_number: o.tracking_number,
    paid_at: o.paid_at,
    delivered_at: o.delivered_at,
    created_at: o.created_at,
    ...(items ? { items: items.map((i) => ({ product_id: i.product_id, name: i.name, unit_price_halalas: i.unit_price_halalas, quantity: i.quantity })) } : {}),
    ...(history ? { history: history.map((h) => ({ status: h.to_status, at: h.created_at, note: h.to_status === 'rejected' || h.to_status === 'cancelled' ? h.note : undefined })) } : {}),
  };
}

export async function orderRoutes(app, { db, config }) {
  app.post('/v1/orders', { preHandler: app.requireRole('customer') }, async (req, reply) => {
    const body = parse(createOrder, req.body);
    const settings = await getSettings(db, config);

    const result = await withTransaction(db, async (c) => {
      const store = (await c.query('SELECT id, name, status FROM stores WHERE id = $1', [body.store_id])).rows[0];
      if (!store || store.status !== 'approved') throw notFound('Store');

      const address = (await c.query('SELECT * FROM addresses WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL', [body.address_id, req.user.id])).rows[0];
      if (!address) throw badRequest('invalid_address', 'Delivery address not found');

      if (body.measurement_profile_id) {
        const mp = await c.query(
          `SELECT 1 FROM measurement_profiles WHERE id = $1 AND user_id = $2 AND status = 'success' AND deleted_at IS NULL`,
          [body.measurement_profile_id, req.user.id],
        );
        if (!mp.rowCount) throw badRequest('invalid_measurements', 'Measurement profile not found');
      }

      const ids = [...new Set(body.items.map((i) => i.product_id))];
      const { rows: products } = await c.query(
        'SELECT id, name, price_halalas FROM products WHERE id = ANY($1::uuid[]) AND store_id = $2 AND active',
        [ids, store.id],
      );
      if (products.length !== ids.length) throw conflict('product_unavailable', 'One or more products are not available from this store');
      const byId = Object.fromEntries(products.map((p) => [p.id, p]));
      const lines = body.items.map((i) => ({ ...byId[i.product_id], quantity: i.quantity, unitPrice: byId[i.product_id].price_halalas }));
      const { subtotal, vat, total } = priceOrder(lines, config.VAT_BPS);

      const { rows } = await c.query(
        `INSERT INTO orders (customer_id, store_id, measurement_profile_id, subtotal_halalas, vat_halalas, total_halalas, currency,
                             commission_bps, delivery_address, customer_notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
        [req.user.id, store.id, body.measurement_profile_id ?? null, subtotal, vat, total, config.CURRENCY,
          settings.commission_bps, addressSnapshot(address), body.notes ?? null],
      );
      const order = rows[0];
      const items = [];
      for (const l of lines) {
        const it = await c.query(
          `INSERT INTO order_items (order_id, product_id, name, unit_price_halalas, quantity) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
          [order.id, l.id, l.name, l.unitPrice, l.quantity],
        );
        items.push(it.rows[0]);
      }
      await c.query(`INSERT INTO order_status_history (order_id, to_status, actor_user_id, actor_kind) VALUES ($1, 'pending_payment', $2, 'customer')`, [order.id, req.user.id]);
      await audit(c, { actor: req.user, action: 'order.created', entityType: 'order', entityId: order.id, details: { total }, ip: req.ip });
      return presentOrder(order, { items, store });
    });
    return reply.code(201).send(result);
  });

  app.get('/v1/orders', { preHandler: app.requireRole('customer') }, async (req) => {
    const { rows } = await db.query(
      `SELECT o.*, s.name AS store_name FROM orders o JOIN stores s ON s.id = o.store_id
        WHERE o.customer_id = $1 ORDER BY o.created_at DESC LIMIT 100`,
      [req.user.id],
    );
    return { orders: rows.map((o) => presentOrder(o, { store: { id: o.store_id, name: o.store_name } })) };
  });

  app.get('/v1/orders/:orderId', { preHandler: app.requireRole('customer') }, async (req) => {
    const id = uuidParam(req.params.orderId, 'Order');
    const o = (await db.query('SELECT * FROM orders WHERE id = $1 AND customer_id = $2', [id, req.user.id])).rows[0];
    if (!o) throw notFound('Order');
    const items = (await db.query('SELECT * FROM order_items WHERE order_id = $1', [o.id])).rows;
    const history = (await db.query('SELECT to_status, note, created_at FROM order_status_history WHERE order_id = $1 ORDER BY id', [o.id])).rows;
    const store = (await db.query('SELECT id, name FROM stores WHERE id = $1', [o.store_id])).rows[0];
    return presentOrder(o, { items, history, store });
  });

  // Unpaid orders can be cancelled by the customer. Paid orders go through support/store.
  app.post('/v1/orders/:orderId/cancel', { preHandler: app.requireRole('customer') }, async (req) => {
    const id = uuidParam(req.params.orderId, 'Order');
    return withTransaction(db, async (c) => {
      const o = (await c.query('SELECT * FROM orders WHERE id = $1 AND customer_id = $2 FOR UPDATE', [id, req.user.id])).rows[0];
      if (!o) throw notFound('Order');
      if (o.status !== 'pending_payment') throw conflict('not_cancellable', 'Paid orders are cancelled through support');
      const active = await c.query(`SELECT 1 FROM payments WHERE order_id = $1 AND status IN ('initiated','authorized','paid','captured')`, [o.id]);
      if (active.rowCount) throw conflict('payment_in_progress', 'A payment for this order is in progress');
      await c.query(`UPDATE orders SET status = 'cancelled', updated_at = now() WHERE id = $1`, [o.id]);
      await c.query(`INSERT INTO order_status_history (order_id, from_status, to_status, actor_user_id, actor_kind) VALUES ($1, 'pending_payment', 'cancelled', $2, 'customer')`, [o.id, req.user.id]);
      await audit(c, { actor: req.user, action: 'order.cancelled', entityType: 'order', entityId: o.id, ip: req.ip });
      return { status: 'cancelled' };
    });
  });

  // One review per delivered order.
  app.post('/v1/orders/:orderId/review', { preHandler: app.requireRole('customer') }, async (req, reply) => {
    const id = uuidParam(req.params.orderId, 'Order');
    const b = parse(z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(1000).optional() }), req.body);
    const o = (await db.query('SELECT * FROM orders WHERE id = $1 AND customer_id = $2', [id, req.user.id])).rows[0];
    if (!o) throw notFound('Order');
    if (o.status !== 'delivered') throw conflict('not_delivered', 'You can review an order after it is delivered');
    const r = await db.query(
      `INSERT INTO reviews (order_id, store_id, customer_id, rating, comment) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (order_id) DO NOTHING RETURNING id, rating, comment, created_at`,
      [o.id, o.store_id, req.user.id, b.rating, b.comment ?? null],
    );
    if (!r.rowCount) throw conflict('already_reviewed', 'You already reviewed this order');
    return reply.code(201).send(r.rows[0]);
  });
}
