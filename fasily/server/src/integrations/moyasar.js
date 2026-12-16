// Moyasar REST client (server side, secret key). Reference: https://docs.moyasar.com
//
// Card numbers, CVCs and Apple Pay tokens never reach this server: the customer's device
// fulfils a payment intent directly with Moyasar using the publishable key. This client
// only creates intents (fixing amount/currency/metadata), reads payments to confirm them,
// and refunds/voids/captures.
import { requestJson } from '../lib/http.js';

export function createMoyasarClient({ apiUrl, secretKey, publishableKey, fetchImpl = fetch }) {
  const base = apiUrl.replace(/\/$/, '');
  // HTTP Basic auth: username = API key, password empty.
  const auth = { Authorization: `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}` };
  const call = (path, opts = {}) =>
    requestJson('Moyasar', fetchImpl, `${base}${path}`, { ...opts, headers: { ...auth, ...(opts.headers || {}) } }).then((r) => r.data);
  const id = (v) => encodeURIComponent(v);

  return {
    // POST /v1/payment_intents. amount, currency, description, callback_url and metadata
    // are locked at creation and cannot be changed by the browser at fulfilment.
    createPaymentIntent: ({ amount, currency, description, callbackUrl, metadata }) =>
      call('/payment_intents', {
        method: 'POST',
        body: { amount, currency, description, callback_url: callbackUrl, metadata },
      }),
    fetchPaymentIntent: (intentId) => call(`/payment_intents/${id(intentId)}`, { retry: true }),
    cancelPaymentIntent: (intentId) => call(`/payment_intents/${id(intentId)}/cancel`, { method: 'POST' }),

    fetchPayment: (paymentId) => call(`/payments/${id(paymentId)}`, { retry: true }),
    // Full refund when amount is omitted; partial otherwise (halalas).
    refundPayment: (paymentId, amount) =>
      call(`/payments/${id(paymentId)}/refund`, { method: 'POST', body: amount ? { amount } : undefined }),
    voidPayment: (paymentId) => call(`/payments/${id(paymentId)}/void`, { method: 'POST' }),
    capturePayment: (paymentId, amount) =>
      call(`/payments/${id(paymentId)}/capture`, { method: 'POST', body: amount ? { amount } : undefined }),

    // Echo the one-time code from a webhook_verification event to activate the webhook.
    verifyWebhook: (webhookId, code) => call(`/webhooks/${id(webhookId)}/verify`, { method: 'POST', body: { code } }),

    // Apple Pay on the web via Moyasar Web Registration (no Apple Developer account needed).
    // Authenticated with the publishable key in the body, as Moyasar documents it.
    requestApplePaySession: ({ validationUrl, displayName, domainName }) =>
      requestJson('Moyasar', fetchImpl, `${base}/applepay/initiate`, {
        method: 'POST',
        body: {
          validation_url: validationUrl,
          display_name: displayName,
          domain_name: domainName,
          publishable_api_key: publishableKey,
        },
      }).then((r) => r.data),
  };
}
