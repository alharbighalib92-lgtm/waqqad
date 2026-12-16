// FASILY checkout (web): mada, Visa, Mastercard, Apple Pay and STC Pay through Moyasar.
//
// Behaviour only, no styling: the approved FASILY design is applied by the front-end team.
// Requires the Moyasar payment form (v2.3.0+ for payment intents):
//   npm install moyasar-payment-form@2.3.3   ->  import 'moyasar-payment-form/dist/moyasar.css'
//   or <script src="https://cdn.jsdelivr.net/npm/moyasar-payment-form@2.3.3/dist/moyasar.umd.js"></script>
//
// Card numbers and Apple Pay tokens go from the browser straight to Moyasar. The FASILY
// server only fixes the amount (payment intent) and confirms the result.

async function api(apiBase, accessToken, path, body) {
  const res = await fetch(`${apiBase}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(body ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data?.error?.message || `Request failed (${res.status})`), { code: data?.error?.code, status: res.status });
  return data;
}

// Tap (default provider): the server creates the charge; the browser goes to Tap's hosted
// page (mada, Visa/Mastercard, Apple Pay, STC Pay) and comes back through
// /v1/payments/callback to your APP_RETURN_URL. Read the result there with readPaymentResult().
export async function startTapCheckout({ apiBase, accessToken, orderId, source }) {
  const session = await api(apiBase, accessToken, `/v1/orders/${orderId}/checkout`, source ? { source } : undefined);
  if (session.status === 'paid') return session;
  if (!session.redirect_url) throw new Error(session.failure_message || 'Payment could not be started');
  window.location.assign(session.redirect_url);
  return session;
}

// Moyasar provider: embedded payment form.
/**
 * Renders the Moyasar payment form for one order inside `element`.
 * @param {object} o
 * @param {string} o.apiBase       FASILY API base URL, e.g. https://api.fasily.sa
 * @param {string} o.accessToken   the signed-in customer's access token
 * @param {string} o.orderId
 * @param {string|HTMLElement} o.element  container for the form (e.g. '.mysr-form')
 * @param {'ar'|'en'} [o.language]
 * @param {(r: {payment: object, order_status: string}) => void} [o.onPaid]
 * @param {(message: string) => void} [o.onFailed]
 */
export async function mountCheckout({ apiBase, accessToken, orderId, element, language = 'ar', onPaid, onFailed }) {
  if (!window.Moyasar) throw new Error('Moyasar payment form is not loaded');
  const session = await api(apiBase, accessToken, `/v1/orders/${orderId}/checkout`);

  // Apple Pay only appears on Apple devices that support it.
  const methods = session.methods.filter((m) => m !== 'applepay' || (window.ApplePaySession && window.ApplePaySession.canMakePayments()));

  window.Moyasar.init({
    element,
    language,
    amount: session.amount,
    currency: session.currency,
    description: session.description,
    publishable_api_key: session.publishable_api_key,
    callback_url: session.callback_url,
    methods,
    supported_networks: session.supported_networks,
    use_payment_intent: true,
    payment_intent: session.intent,
    apple_pay: {
      country: session.apple_pay.country,
      label: session.apple_pay.label,
      validate_merchant_url: session.apple_pay.validate_merchant_url,
    },
    // Fired when Moyasar has created the payment (Apple Pay / STC Pay finish here; cards
    // then go through 3-D Secure and come back via the server callback).
    on_completed: async (payment) => {
      try {
        const r = await api(apiBase, accessToken, `/v1/payments/${session.payment_id}/confirm`, { provider_payment_id: payment.id });
        if (r.payment.status === 'paid' || r.payment.status === 'captured') onPaid?.(r);
        else if (r.payment.status === 'failed') onFailed?.(r.payment.failure_message || 'Payment failed');
      } catch (err) {
        // The webhook still confirms the payment server-side; the app can poll the order.
        console.warn('FASILY confirm failed', err);
      }
    },
    on_failure: async (error) => onFailed?.(typeof error === 'string' ? error : 'Payment failed'),
  });
  return session;
}

// On the page at APP_RETURN_URL: the server redirects here after 3-D Secure with
// ?order_id=&payment_id=&status=paid|failed|initiated|flagged|pending
export function readPaymentResult(search = window.location.search) {
  const q = new URLSearchParams(search);
  return { orderId: q.get('order_id'), paymentId: q.get('payment_id'), status: q.get('status') };
}
