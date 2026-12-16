// Minimal order creation: what payments need to charge a server-computed amount.
// Prices always come from the database, never from the client.
import { z } from 'zod';
import { withTransaction } from '../../db/pool.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { priceOrder } from '../../lib/money.js';
import { audit } from '../../lib/audit.js';
import { isUuid } from '../payments/service.js';

const createOrder = z.object({
  store_id: z.uuid(),
  measurement_profile_id: z.uuid().optional(),
  items: z.array(z.object({ product_id: z.uuid(), quantity: z.number().int().min(1).max(20) })).min(1).max(20),
});

function present(o, items) {
  return {
    id: o.id,
    number: o.number,
    status: o.status,
    store_id: o.store_id,
    measurement_profile_id: o.measurement_profile_id,
    subtotal_halalas: o.subtotal_halalas,
    vat_halalas: o.vat_halalas,
    total_halalas: o.total_halalas,
    currency: o.currency,
    paid_at: o.paid_at,
    created_at: o.created_at,
    ...(items ? { items: items.map((i) => ({ product_id: i.product_id, name: i.name, unit_price_halalas: i.unit_price_halalas, quantity: i.quantity })) } : {}),
  };
}

export async function orderRoutes(app, { db, config }) {
  app.post('/v1/orders', { preHandler: app.requireRole('customer') }, async (req, reply) => {
    const r = createOrder.safeParse(req.body ?? {});
    if (!r.success) throw badRequest('validation_error', 'Invalid order', z.flattenError(r.error).fieldErrors);
    const body = r.data;

    const result = await withTransaction(db, async (c) => {
      const store = (await c.query('SELECT id, status FROM stores WHERE id = $1', [body.store_id])).rows[0];
      if (!store || store.status !== 'approved') throw notFound('Store');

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
        `INSERT INTO orders (customer_id, store_id, measurement_profile_id, subtotal_halalas, vat_halalas, total_halalas, currency)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [req.user.id, store.id, body.measurement_profile_id ?? null, subtotal, vat, total, config.CURRENCY],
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
      await audit(c, { actor: req.user, action: 'order.created', entityType: 'order', entityId: order.id, details: { total }, ip: req.ip });
      return present(order, items);
    });
    return reply.code(201).send(result);
  });

  app.get('/v1/orders', { preHandler: app.requireRole('customer') }, async (req) => {
    const { rows } = await db.query('SELECT * FROM orders WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 100', [req.user.id]);
    return { orders: rows.map((o) => present(o)) };
  });

  app.get('/v1/orders/:orderId', { preHandler: app.requireRole('customer') }, async (req) => {
    if (!isUuid(req.params.orderId)) throw notFound('Order');
    const o = (await db.query('SELECT * FROM orders WHERE id = $1 AND customer_id = $2', [req.params.orderId, req.user.id])).rows[0];
    if (!o) throw notFound('Order');
    const items = (await db.query('SELECT * FROM order_items WHERE order_id = $1', [o.id])).rows;
    return present(o, items);
  });
}
