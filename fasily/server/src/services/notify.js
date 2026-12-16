// Role-based notifications: stored in-app (always) and pushed via FCM when configured.
// Texts follow the FASILY requirement document (Arabic first, English second).

const T = {
  // Customer
  order_paid:            { ar: ['تم استلام الدفع', 'طلبك رقم {number} وصل إلى المتجر'], en: ['Payment received', 'Order #{number} has been sent to the store'] },
  order_confirmed:       { ar: ['تم قبول طلبك', 'قبل المتجر طلبك رقم {number}'], en: ['Your order was accepted', 'The store accepted order #{number}'] },
  order_rejected:        { ar: ['تعذر تنفيذ طلبك', 'رفض المتجر الطلب رقم {number}: {reason}. سيتم استرداد المبلغ'], en: ['Your order was declined', 'Order #{number} was declined: {reason}. You will be refunded'] },
  order_tailoring:       { ar: ['بدأ المتجر التفصيل', 'بدأ تفصيل طلبك رقم {number}'], en: ['Tailoring started', 'Order #{number} is being tailored'] },
  order_quality_check:   { ar: ['فحص الجودة', 'طلبك رقم {number} في مرحلة فحص الجودة'], en: ['Quality check', 'Order #{number} is in quality check'] },
  order_ready:           { ar: ['ثوبك جاهز', 'طلبك رقم {number} جاهز'], en: ['Your thobe is ready', 'Order #{number} is ready'] },
  order_shipping:        { ar: ['طلبك خرج للتوصيل', 'طلبك رقم {number} في الطريق إليك'], en: ['Out for delivery', 'Order #{number} is on its way'] },
  order_delivered:       { ar: ['تم التسليم', 'تم تسليم طلبك رقم {number}'], en: ['Delivered', 'Order #{number} was delivered'] },
  order_cancelled:       { ar: ['تم إلغاء الطلب', 'تم إلغاء طلبك رقم {number}: {reason}. سيتم استرداد المبلغ'], en: ['Order cancelled', 'Order #{number} was cancelled: {reason}. You will be refunded'] },
  order_refunded:        { ar: ['تم الاسترداد', 'تم استرداد مبلغ الطلب رقم {number}'], en: ['Refunded', 'Order #{number} was refunded'] },
  home_accepted:         { ar: ['تم قبول طلب القياس', 'المفصّل {name} قبل طلب القياس رقم {number}'], en: ['Measurement request accepted', '{name} accepted measurement request #{number}'] },
  home_on_the_way:       { ar: ['المفصّل في الطريق', 'المفصّل في الطريق إليك'], en: ['On the way', 'Your Al-Mufassal is on the way'] },
  home_arrived:          { ar: ['وصل المفصّل', 'المفصّل وصل إلى موقعك'], en: ['Arrived', 'Your Al-Mufassal has arrived'] },
  home_submitted:        { ar: ['مقاساتك جاهزة', 'تم حفظ مقاساتك في حسابك'], en: ['Measurements ready', 'Your measurements were saved to your account'] },
  // Store
  store_new_order:       { ar: ['طلب جديد', 'طلب جديد رقم {number} — تم الدفع'], en: ['New order', 'New paid order #{number}'] },
  store_order_action:    { ar: ['طلب يحتاج معالجة', 'الطلب رقم {number} يحتاج معالجة: {reason}'], en: ['Order needs attention', 'Order #{number} needs attention: {reason}'] },
  // Al-Mufassal
  mufassal_nearby:       { ar: ['طلب قياس قريب', 'طلب قياس جديد في {city}'], en: ['Nearby measurement request', 'New measurement request in {city}'] },
  mufassal_assigned:     { ar: ['تم إسناد طلب إليك', 'طلب القياس رقم {number} أصبح باسمك'], en: ['Request assigned to you', 'Measurement request #{number} is yours'] },
  mufassal_payout:       { ar: ['تم تحويل مستحقاتك', 'تم تحويل {amount} ريال إلى حسابك'], en: ['Payout sent', 'SAR {amount} was transferred to you'] },
  // Applicants
  application_status:    { ar: ['تحديث حالة الحساب', 'حالة طلبك: {status_ar}'], en: ['Account status update', 'Your application status: {status}'] },
  // Staff
  admin_new_partner:     { ar: ['تسجيل متجر جديد', 'طلب تسجيل متجر: {name}'], en: ['New store application', 'Store application: {name}'] },
  admin_new_mufassal:    { ar: ['تسجيل مفصّل جديد', 'طلب تسجيل مفصّل جديد'], en: ['New Al-Mufassal application', 'A new Al-Mufassal applied'] },
  admin_new_complaint:   { ar: ['شكوى جديدة', 'تذكرة رقم {number}: {subject}'], en: ['New complaint', 'Ticket #{number}: {subject}'] },
  admin_payment_failed:  { ar: ['عملية دفع فاشلة', 'فشل الدفع للطلب رقم {number}'], en: ['Payment failed', 'Payment failed for order #{number}'] },
  admin_refund_failed:   { ar: ['فشل الاسترداد', 'تعذر استرداد مبلغ الدفع {payment}: {reason}'], en: ['Refund failed', 'Refund failed for payment {payment}: {reason}'] },
  admin_suspicious:      { ar: ['نشاط مشبوه', '{details}'], en: ['Suspicious activity', '{details}'] },
};

export const STATUS_AR = {
  pending: 'تحت المراجعة', under_review: 'جاري التحقق', approved: 'تمت الموافقة', rejected: 'مرفوض',
  suspended: 'موقوف', documents_required: 'يحتاج مستندات',
};

const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));

export function createNotifier({ db, push, log }) {
  const pending = new Set();
  const track = (p) => { pending.add(p); p.finally(() => pending.delete(p)); };

  async function notify(userIds, type, vars = {}, data = {}) {
    const t = T[type];
    if (!t) throw new Error(`Unknown notification type ${type}`);
    const ids = [...new Set([].concat(userIds).filter(Boolean))];
    const rows = [];
    for (const userId of ids) {
      const { rows: r } = await db.query(
        `INSERT INTO notifications (user_id, type, title_ar, title_en, body_ar, body_en, data)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, user_id`,
        [userId, type, fill(t.ar[0], vars), fill(t.en[0], vars), fill(t.ar[1], vars), fill(t.en[1], vars), { ...data, type }],
      );
      rows.push(r[0]);
    }
    if (push.enabled) {
      for (const r of rows) {
        track(push.sendToUser(r.user_id, { title: fill(t.ar[0], vars), body: fill(t.ar[1], vars), data: { ...data, type, notification_id: r.id } })
          .then((n) => n && db.query('UPDATE notifications SET pushed_at = now() WHERE id = $1', [r.id]))
          .catch((err) => log.warn({ err: err.message }, 'push failed')));
      }
    }
    return rows.length;
  }

  // Every active super admin, and admin staff holding the permission.
  async function notifyStaff(permission, type, vars, data) {
    const { rows } = await db.query(
      `SELECT id FROM users WHERE status = 'active' AND (role = 'super_admin' OR (role = 'admin' AND $1 = ANY(permissions)))`,
      [permission],
    );
    return notify(rows.map((r) => r.id), type, vars, data);
  }

  // Never let a notification failure break the business action that triggered it.
  const safe = (fn) => (...args) => {
    const p = fn(...args).catch((err) => { log.error({ err: err.message }, 'notification failed'); return 0; });
    track(p);
    return p;
  };

  return {
    notify: safe(notify),
    notifyStaff: safe(notifyStaff),
    drain: () => Promise.allSettled([...pending]),
  };
}
