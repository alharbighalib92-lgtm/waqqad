import { UpstreamError } from './errors.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// JSON HTTP call with a timeout. Retries network errors, 429 and 5xx with backoff, but
// only when `retry` is true: use it for reads and for writes that are idempotent
// upstream (for example Moyasar intent creation is not, so it is not retried).
export async function requestJson(provider, fetchImpl, url, { method = 'GET', headers = {}, body, timeoutMs = 20000, retry = false, retries = 2 } = {}) {
  let attempt = 0;
  for (;;) {
    let res;
    try {
      res = await fetchImpl(url, {
        method,
        headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      if (retry && attempt < retries) {
        attempt += 1;
        await sleep(300 * 2 ** attempt);
        continue;
      }
      throw new UpstreamError(provider, 0, null, `${provider} is unreachable: ${err.message}`);
    }
    const text = await res.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 500) }; }
    }
    if (res.ok) return { status: res.status, data };
    if (retry && attempt < retries && (res.status === 429 || res.status >= 500)) {
      attempt += 1;
      await sleep(300 * 2 ** attempt);
      continue;
    }
    throw new UpstreamError(provider, res.status, data, data?.message ? `${provider}: ${data.message}` : undefined);
  }
}
