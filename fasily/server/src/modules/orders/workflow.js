// Order status workflow (store, SUNMI device and admin share it).
//
//   pending_payment → new (paid) → confirmed → tailoring → quality_check → ready → shipping → delivered
//                      └→ rejected (store, with reason; refunded automatically)
//   any paid, undelivered order → cancelled (admin, with reason; refunded automatically)
import { withTransaction, afterCommit } from '../../db/pool.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';

const STORE_FLOW = {
  new: ['confirmed', 'rejected'],
  confirmed: ['tailoring'],
  tailoring: ['quality_check'],
  quality_check: ['ready', 'tailoring'],
  ready: ['shipping'],
  shipping: ['delivered'],
};
const CANCELLABLE = ['new', 'confirmed', 'tailoring', 'quality_check', 'ready', 'shipping'];
export const ACTIVE_STATUSES = ['new', 'confirmed', 'tailoring', 'quality_check', 'ready', 'shipping'];

export function createOrderWorkflow({ db, payments, notifier, log }) {
  async function changeStatus({ orderId, to, actor, actorKind, storeId, reason, trackingNumber, courierName, ip }) {
    return withTransaction(db, async (c) => {
      const o = (await c.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId])).rows[0];
      if (!o || (storeId && o.store_id !== storeId)) throw notFound('Order');
      const isAdmin = actorKind === 'admin';
      const allowed = [...(STORE_FLOW[o.status] ?? []), ...(isAdmin && CANCELLABLE.includes(o.status) ? ['cancelled'] : [])];
      if (!allowed.includes(to)) throw conflict('invalid_transition', `Cannot move an order from ${o.status} to ${to}`);
      if (['rejected', 'cancelled'].includes(to) && !reason) throw badRequest('reason_required', 'A reason is required');
      if (to === 'shipping' && !courierName) throw badRequest('courier_required', 'Enter the delivery company');

      const updated = (await c.query(
        `UPDATE orders SET status = $2, updated_at = now(),
           rejection_reason = CASE WHEN $2 IN ('rejected','cancelled') THEN $3 ELSE rejection_reason END,
           tracking_number = COALESCE($4, tracking_number), courier_name = COALESCE($5, courier_name),
           delivered_at = CASE WHEN $2 = 'delivered' THEN now() ELSE delivered_at END
         WHERE id = $1 RETURNING *`,
        [o.id, to, reason ?? null, trackingNumber ?? null, courierName ?? null],
      )).rows[0];
      await c.query(
        `INSERT INTO order_status_history (order_id, from_status, to_status, actor_user_id, actor_kind, note) VALUES ($1, $2, $3, $4, $5, $6)`,
        [o.id, o.status, to, actor?.id ?? null, actorKind, reason ?? null],
      );
      await audit(c, { actor, action: `order.${to}`, entityType: 'order', entityId: o.id, details: { from: o.status, reason, via: actorKind }, ip });

      afterCommit(c, () => notifier.notify(o.customer_id, `order_${to}`, { number: o.number, reason: reason ?? '' }, { order_id: o.id, status: to }));
      if (['rejected', 'cancelled'].includes(to)) {
        afterCommit(c, () => payments.refundOrder(o.id, `order ${to}: ${reason}`, actor)
          .catch((err) => log.error({ order_id: o.id, err: err.message }, 'automatic refund failed')));
      }
      return updated;
    });
  }
  return { changeStatus };
}
