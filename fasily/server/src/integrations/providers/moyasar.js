// Moyasar adapter (payment intents). Kept as an alternative provider: PAYMENT_PROVIDER=moyasar.
import { createMoyasarClient } from '../moyasar.js';
import { safeEqual } from '../../lib/crypto.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = new Set(['initiated', 'paid', 'failed', 'authorized', 'captured', 'refunded', 'voided']);

export function normalizeMoyasarPayment(mp) {
  const src = mp.source || {};
  return {
    id: mp.id,
    status: STATUSES.has(mp.status) ? mp.status : null,
    amount: mp.amount,
    currency: mp.currency,
    metadata: { order_id: mp.metadata?.order_id, payment_id: mp.metadata?.payment_id },
    method: src.type ?? null,
    cardCompany: src.company ?? null,
    last4: typeof src.number === 'string' ? src.number.replace(/\D/g, '').slice(-4) || null : null,
    failureMessage: mp.status === 'failed' ? src.message ?? 'Payment failed' : null,
    refunded: Number.isInteger(mp.refunded) ? mp.refunded : null,
    live: null,
  };
}

export function createMoyasarProvider({ config, fetchImpl }) {
  const moyasar = createMoyasarClient({
    apiUrl: config.MOYASAR_API_URL,
    secretKey: config.MOYASAR_SECRET_KEY,
    publishableKey: config.MOYASAR_PUBLISHABLE_KEY,
    fetchImpl,
  });
  const api = config.PUBLIC_API_URL.replace(/\/$/, '');

  return {
    name: 'moyasar',
    client: moyasar,
    isPaymentId: (v) => typeof v === 'string' && UUID_RE.test(v),
    paymentIdFromReturn: (query) => query.id,

    async startCheckout({ order, payment, urls }) {
      const intent = await moyasar.createPaymentIntent({
        amount: order.total_halalas,
        currency: order.currency,
        description: `FASILY order #${order.number}`,
        callbackUrl: urls.callback,
        metadata: { order_id: order.id, payment_id: payment.id, order_number: String(order.number) },
      });
      return {
        checkoutRef: intent.id,
        providerPaymentId: null,
        expiresAt: intent.expires_at,
        result: null,
        client: {
          description: intent.description,
          callback_url: urls.callback,
          expires_at: intent.expires_at,
          intent: { id: intent.id, client_secret: intent.client_secret },
          publishable_api_key: config.MOYASAR_PUBLISHABLE_KEY,
          methods: config.APPLE_PAY_DOMAIN ? ['creditcard', 'applepay', 'stcpay'] : ['creditcard', 'stcpay'],
          supported_networks: ['mada', 'visa', 'mastercard'],
          apple_pay: {
            country: 'SA',
            label: config.APPLE_PAY_LABEL,
            validate_merchant_url: `${api}/v1/payments/applepay/validate-merchant`,
          },
        },
      };
    },

    cancelCheckout: (intentId) => moyasar.cancelPaymentIntent(intentId),
    fetchPayment: async (id) => normalizeMoyasarPayment(await moyasar.fetchPayment(id)),

    async refund(row, amountHalalas) {
      const mp = await moyasar.refundPayment(row.provider_payment_id, amountHalalas);
      return { providerRefundId: null, status: 'succeeded', payment: normalizeMoyasarPayment(mp) };
    },
    void: async (row) => normalizeMoyasarPayment(await moyasar.voidPayment(row.provider_payment_id)),

    // Moyasar puts the webhook's secret_token in the body.
    parseWebhook(headers, body) {
      if (!body || typeof body !== 'object' || !safeEqual(body.secret_token, config.MOYASAR_WEBHOOK_SECRET)) return { ok: false };
      if (typeof body.id !== 'string' || typeof body.type !== 'string') return { ok: true, ignore: true };
      const base = { ok: true, eventId: `moyasar:${body.id}`, type: body.type, live: typeof body.live === 'boolean' ? body.live : null };
      if (body.type === 'webhook_verification') return { ...base, verification: body.data };
      return { ...base, providerPaymentId: body.type.startsWith('payment_') ? body.data?.id ?? null : null };
    },
    verifyWebhook: ({ webhook_id: webhookId, verification_code: code }) =>
      webhookId && code ? moyasar.verifyWebhook(webhookId, code) : Promise.resolve(),
  };
}
