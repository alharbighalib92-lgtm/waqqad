// FASILY AI camera measurement (web / WebView) with the hosted Bodygram Scanner.
//
// Behaviour only, no styling. The Bodygram API key never reaches the device: the FASILY
// server issues a single-use scan session and verifies the finished scan belongs to it.
// Docs: https://docs.bodygram.com/platform/scanner  and  /platform/scanner-events

const SDK_URL = 'https://www.platform.bodygram.com/sdk.js';

function loadSdk() {
  if (window.BGPlatformSDK) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SDK_URL;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load the Bodygram SDK'));
    document.head.appendChild(s);
  });
}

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

/**
 * Opens the Bodygram Scanner in an iframe inside `container`.
 * @param {object} o
 * @param {string} o.apiBase
 * @param {string} o.accessToken
 * @param {HTMLElement} o.container
 * @param {'ar'|'en'} [o.locale]
 * @param {{age:number, gender:'male'|'female', height_cm:number, weight_kg:number}} [o.prefill]
 * @param {(profile: object) => void} o.onProfile   saved measurement profile (thobe sizes in cm)
 * @param {(reason: string) => void} [o.onError]
 * @param {() => void} [o.onClose]
 * @param {(step: string) => void} [o.onStep]
 * @returns {Promise<() => void>} call to close the scanner
 */
export async function openBodygramScanner({ apiBase, accessToken, container, locale = 'ar', prefill, onProfile, onError, onClose, onStep }) {
  const session = await api(apiBase, accessToken, '/v1/measurements/scan-sessions', { locale, prefill });
  await loadSdk();

  const iframe = document.createElement('iframe');
  iframe.src = session.scanner_url;
  iframe.setAttribute('allow', 'camera; microphone; accelerometer; magnetometer; gyroscope');
  iframe.setAttribute('data-bg-scanflow', 'true');
  iframe.style.width = '100%';
  iframe.style.height = '100%';
  iframe.style.border = '0';
  container.appendChild(iframe);
  window.BGPlatformSDK.init({ shouldSetupIframe: true }); // must run after the iframe is in the DOM

  let finished = false;
  const close = () => {
    window.removeEventListener('message', onMessage);
    iframe.remove();
    if (window.BGPlatformSDK) window.BGPlatformSDK.isInitialized = false;
  };

  async function onMessage(event) {
    if (event.origin !== session.scanner_origin) return;
    const { type, payload } = event.data ?? {};
    if (typeof type !== 'number') return;
    if (type === 0) { close(); onClose?.(); }
    if (type === 7) onStep?.(payload?.step);
    if (type === 3) onError?.(payload?.reason || 'scan_failed');
    if (type === 2 && !finished) {
      finished = true;
      try {
        const { profile } = await api(apiBase, accessToken, `/v1/measurements/scan-sessions/${session.session_id}/complete`, { scan_id: payload.scanId || payload.id });
        close();
        if (profile.status === 'success') onProfile(profile);
        else onError?.(profile.error_code || 'scan_failed');
      } catch (err) {
        finished = false;
        onError?.(err.code || err.message);
      }
    }
  }
  window.addEventListener('message', onMessage);
  return close;
}
