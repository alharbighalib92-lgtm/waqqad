// Tap Payments REST client (server side, secret key). Reference: https://developers.tap.company
// Amounts are decimals in the currency's standard unit (SAR: 2 decimals), not halalas.
import { createHmac } from 'node:crypto';
import { requestJson } from '../lib/http.js';

export function createTapClient({ apiUrl, secretKey, fetchImpl = fetch }) {
  const base = apiUrl.replace(/\/$/, '');
  const headers = { Authorization: `Bearer ${secretKey}` };
  const call = (path, opts = {}) =>
    requestJson('Tap', fetchImpl, `${base}${path}`, { ...opts, headers }).then((r) => r.data);
  const id = (v) => encodeURIComponent(v);

  return {
    // POST /v2/charges. reference.idempotent makes a retried request return the same charge.
    createCharge: (body) => call('/charges', { method: 'POST', body }),
    getCharge: (chargeId) => call(`/charges/${id(chargeId)}`, { retry: true }),
    // POST /v2/refunds {charge_id, amount, currency, reason}
    createRefund: (body) => call('/refunds', { method: 'POST', body }),
    getRefund: (refundId) => call(`/refunds/${id(refundId)}`, { retry: true }),
    // Turns Apple's encrypted PKPayment token into a Tap token (tok_...) to charge.
    createApplePayToken: (tokenData) => call('/tokens', { method: 'POST', body: { type: 'applepay', token_data: tokenData } }),
  };
}

const DECIMALS = { BHD: 3, KWD: 3, OMR: 3, JOD: 3 };
export const formatTapAmount = (amount, currency) => Number(amount).toFixed(DECIMALS[currency] ?? 2);

// Webhook signature: HMAC-SHA256 (secret key) of
// x_id{id}x_amount{amount}x_currency{currency}x_gateway_reference{reference.gateway}
// x_payment_reference{reference.payment}x_status{status}x_created{transaction.created}
// sent in the "hashstring" header. https://developers.tap.company/docs/webhook
export function tapHashString(obj, secretKey) {
  const s =
    `x_id${obj.id ?? ''}` +
    `x_amount${formatTapAmount(obj.amount, obj.currency)}` +
    `x_currency${obj.currency ?? ''}` +
    `x_gateway_reference${obj.reference?.gateway ?? ''}` +
    `x_payment_reference${obj.reference?.payment ?? ''}` +
    `x_status${obj.status ?? ''}` +
    `x_created${obj.transaction?.created ?? ''}`;
  return createHmac('sha256', secretKey).update(s).digest('hex');
}
