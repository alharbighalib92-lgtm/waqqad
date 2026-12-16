// Tap Payments adapter.
//
// Checkout creates a Tap charge on the server with the amount from our database. By default
// the source is "src_all": the customer pays on Tap's hosted page, which shows every method
// enabled on the account (mada, Visa, Mastercard, Apple Pay, STC Pay). Card data stays with
// Tap. Native Apple Pay (iOS) and Tap Card SDK tokens are charged from the server too.
import { createTapClient, formatTapAmount, tapHashString } from '../tap.js';
import { safeEqual } from '../../lib/crypto.js';
import { badRequest, conflict } from '../../lib/errors.js';

const STATUS = {
  INITIATED: 'initiated',
  IN_PROGRESS: 'initiated',
  CAPTURED: 'paid',
  AUTHORIZED: 'authorized',
  VOID: 'voided',
  ABANDONED: 'failed',
  CANCELLED: 'failed',
  FAILED: 'failed',
  DECLINED: 'failed',
  RESTRICTED: 'failed',
  TIMEDOUT: 'failed',
  UNKNOWN: 'failed',
};
const REFUND_STATUS = { PENDING: 'pending', IN_PROGRESS: 'pending', INITIATED: 'pending', REFUNDED: 'succeeded' };

export const TAP_SOURCES = ['src_all', 'src_card', 'src_sa.mada', 'src_sa.stcpay'];
const CHARGE_ID = /^chg_[A-Za-z0-9]{6,64}$/;
const TOKEN_ID = /^tok_[A-Za-z0-9]{6,64}$/;

const toHalalas = (amount) => Math.round(Number(amount) * 100);

// Splits a Saudi mobile (05xxxxxxxx or +9665xxxxxxxx) into Tap's {country_code, number}.
function tapPhone(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  const local = digits.replace(/^(00966|966|0)/, '');
  return /^5\d{8}$/.test(local) ? { country_code: '966', number: local } : undefined;
}

export function normalizeTapCharge(c) {
  const failed = STATUS[c.status] === 'failed';
  const method = c.source?.payment_method ?? c.card?.brand ?? null;
  return {
    id: c.id,
    status: STATUS[c.status] ?? 'failed',
    amount: toHalalas(c.amount),
    currency: c.currency,
    metadata: { order_id: c.metadata?.order_id, payment_id: c.metadata?.payment_id },
    method: method ? String(method).toLowerCase() : null,
    cardCompany: c.card?.brand ? String(c.card.brand).toLowerCase() : null,
    last4: c.card?.last_four ?? null,
    failureMessage: failed ? c.response?.message ?? c.status : null,
    refunded: null, // Tap reports refunds as separate objects; we track them in payment_refunds.
    live: typeof c.live_mode === 'boolean' ? c.live_mode : null,
    redirectUrl: c.transaction?.url ?? null,
  };
}

export function createTapProvider({ config, fetchImpl }) {
  const tap = createTapClient({ apiUrl: config.TAP_API_URL, secretKey: config.TAP_SECRET_KEY, fetchImpl });

  return {
    name: 'tap',
    isPaymentId: (v) => typeof v === 'string' && CHARGE_ID.test(v),
    paymentIdFromReturn: (query) => query.tap_id,

    async startCheckout({ order, payment, customer, urls, options = {} }) {
      let sourceId = options.source ?? 'src_all';
      if (options.apple_pay_token) {
        const token = await tap.createApplePayToken(options.apple_pay_token);
        if (!token?.id) throw badRequest('apple_pay_failed', 'Apple Pay token was not accepted');
        sourceId = token.id;
      } else if (options.card_token) {
        if (!TOKEN_ID.test(options.card_token)) throw badRequest('invalid_card_token', 'Invalid card token');
        sourceId = options.card_token;
      } else if (!TAP_SOURCES.includes(sourceId)) {
        throw badRequest('invalid_source', `source must be one of ${TAP_SOURCES.join(', ')}`);
      }

      const [firstName, ...rest] = String(customer.full_name || 'FASILY Customer').trim().split(/\s+/);
      const charge = await tap.createCharge({
        amount: Number(formatTapAmount(order.total_halalas / 100, order.currency)),
        currency: order.currency,
        customer_initiated: true,
        threeDSecure: true,
        save_card: false,
        description: `FASILY order #${order.number}`,
        metadata: { order_id: order.id, payment_id: payment.id, order_number: String(order.number) },
        reference: { transaction: payment.id, order: String(order.number), idempotent: payment.id },
        customer: {
          first_name: firstName,
          ...(rest.length ? { last_name: rest.join(' ') } : {}),
          ...(customer.email ? { email: customer.email } : {}),
          ...(tapPhone(customer.phone) ? { phone: tapPhone(customer.phone) } : {}),
        },
        ...(config.TAP_MERCHANT_ID ? { merchant: { id: config.TAP_MERCHANT_ID } } : {}),
        source: { id: sourceId },
        post: { url: urls.webhook },
        redirect: { url: urls.callback },
      });
      const normalized = normalizeTapCharge(charge);
      return {
        checkoutRef: charge.id,
        providerPaymentId: charge.id,
        expiresAt: null,
        result: normalized,
        client: { redirect_url: normalized.status === 'initiated' ? normalized.redirectUrl : null },
      };
    },

    cancelCheckout: async () => {}, // Tap charges expire on their own (30 minutes by default).

    fetchPayment: async (chargeId) => normalizeTapCharge(await tap.getCharge(chargeId)),

    async refund(row, amountHalalas, { localRefundId, reason }) {
      const r = await tap.createRefund({
        charge_id: row.provider_payment_id,
        amount: Number(formatTapAmount(amountHalalas / 100, row.currency)),
        currency: row.currency,
        reason: reason === 'duplicate' ? 'duplicate' : 'requested_by_customer',
        reference: { merchant: localRefundId, idempotent: localRefundId },
        metadata: { payment_id: row.id, refund_id: localRefundId },
        post: { url: `${config.PUBLIC_API_URL.replace(/\/$/, '')}/v1/webhooks/tap` },
      });
      return { providerRefundId: r.id, status: REFUND_STATUS[r.status] ?? 'failed', message: r.response?.message ?? null };
    },

    async void() {
      throw conflict('not_supported', 'Captured Tap payments are refunded, not voided');
    },

    // Verifies the "hashstring" header, then tells the service which charge/refund to re-read.
    parseWebhook(headers, body) {
      if (!body || typeof body !== 'object' || typeof body.id !== 'string') return { ok: false };
      const expected = tapHashString(body, config.TAP_SECRET_KEY);
      if (!safeEqual(headers.hashstring, expected)) return { ok: false };
      const base = { ok: true, eventId: `tap:${body.id}:${body.status}`, type: `${body.object}.${body.status}`, live: typeof body.live_mode === 'boolean' ? body.live_mode : null };
      if (body.object === 'refund') {
        return { ...base, providerPaymentId: body.charge_id ?? null, refund: { providerRefundId: body.id, status: REFUND_STATUS[body.status] ?? 'failed' } };
      }
      return { ...base, providerPaymentId: body.object === 'charge' ? body.id : null };
    },
  };
}
