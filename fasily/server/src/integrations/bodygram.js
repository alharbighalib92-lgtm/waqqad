// Bodygram Platform REST client (server side, organization API key).
// Reference: https://docs.bodygram.com/platform/endpoints
//
// Units: height in millimetres, weight in grams; measurements come back in millimetres.
// A scan that fails still returns HTTP 200 with entry.status === "failure".
import { requestJson } from '../lib/http.js';

export const SCOPE_CREATE = 'api.platform.bodygram.com/scans:create';
export const SCOPE_READ = 'api.platform.bodygram.com/scans:read';

export function createBodygramClient({ apiUrl, scannerUrl, orgId, apiKey, fetchImpl = fetch }) {
  const base = `${apiUrl.replace(/\/$/, '')}/api/orgs/${encodeURIComponent(orgId)}`;
  // The key is the whole header value: no "Bearer" prefix.
  const headers = { Authorization: apiKey };
  const call = (path, opts = {}) =>
    requestJson('Bodygram', fetchImpl, `${base}${path}`, { timeoutMs: 90000, ...opts, headers }).then((r) => r.data);
  const id = (v) => encodeURIComponent(v);

  return {
    // Stats only: measurements + avatar.
    createStatsScan: ({ age, gender, heightMm, weightG, customScanId }) =>
      call('/scans', {
        method: 'POST',
        body: { customScanId, statsEstimations: { age, gender, height: heightMm, weight: weightG } },
      }),
    // Stats + front and right photos (raw base64 JPEG, no data: prefix):
    // adds body composition and posture.
    createPhotoScan: ({ age, gender, heightMm, weightG, frontPhoto, rightPhoto, customScanId }) =>
      call('/scans', {
        method: 'POST',
        body: {
          customScanId,
          photoScan: { age, gender, height: heightMm, weight: weightG, frontPhoto, rightPhoto },
        },
      }),
    getScan: (scanId) => call(`/scans/${id(scanId)}`, { retry: true }),
    listScans: ({ limit = 30, direction = 'descending', after, customScanId } = {}) => {
      const q = new URLSearchParams({ limit: String(limit), direction });
      if (after) q.set('after', after);
      if (customScanId) q.set('customScanId', customScanId);
      return call(`/scans?${q}`, { retry: true });
    },
    // Irreversible. A 404 means it is already gone.
    deleteScan: (scanId) => call(`/scans/${id(scanId)}`, { method: 'DELETE' }),
    // Short-lived token the phone uses with the hosted Bodygram Scanner. Never send the API key.
    createScanToken: ({ customScanId, lifetime, scope = [SCOPE_CREATE] }) =>
      call('/scan-tokens', { method: 'POST', body: { scope, lifetime, customScanId } }),

    // https://www.platform.bodygram.com/{LOCALE}/{ORG_ID}/scan?token=...  (must be the www host
    // or iframe camera permissions are lost across the redirect).
    buildScannerUrl: ({ token, locale = 'ar', system = 'metric', prefill }) => {
      const url = new URL(`${scannerUrl.replace(/\/$/, '')}/${locale}/${encodeURIComponent(orgId)}/scan`);
      url.searchParams.set('token', token);
      url.searchParams.set('system', system);
      url.searchParams.set('scanflow-v2', 'true');
      if (prefill) {
        // Scanner prefill is in cm / kg (metric system).
        url.searchParams.set('height', String(Math.round(prefill.heightCm)));
        url.searchParams.set('weight', String(Math.round(prefill.weightKg)));
        url.searchParams.set('age', String(prefill.age));
        url.searchParams.set('gender', prefill.gender);
      }
      return url.toString();
    },
  };
}

// Converts Bodygram body measurements (mm) to the sizes a thobe tailor works with (cm).
// These are body measurements: the store adds its own ease/allowance when cutting.
const THOBE_FIELDS = {
  neck: 'neckGirth',
  collar: 'neckBaseGirth',
  chest: 'bustGirth',
  waist: 'waistGirth',
  bellyWaist: 'bellyWaistGirth',
  hip: 'hipGirth',
  shoulderWidth: 'acrossBackShoulderWidth',
  sleeveLength: 'outerArmLengthR',
  upperArm: 'upperArmGirthR',
  wrist: 'wristGirthR',
  backNeckToWaist: 'backNeckPointToWaist',
  thobeLength: 'backNeckPointToGroundContoured',
};

export function deriveThobeSizes(measurements) {
  if (!Array.isArray(measurements)) return null;
  const byName = Object.fromEntries(measurements.map((m) => [m.name, m]));
  const out = {};
  for (const [field, name] of Object.entries(THOBE_FIELDS)) {
    const m = byName[name];
    if (m && m.unit === 'mm' && Number.isFinite(m.value)) out[field] = Math.round(m.value) / 10;
  }
  return Object.keys(out).length ? { unit: 'cm', ...out } : null;
}

// Strips an optional data URL prefix and checks the string is base64 JPEG.
export function normalizeJpegBase64(input) {
  const raw = String(input).replace(/^data:image\/jpe?g;base64,/i, '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) return null;
  // JPEG files start with FF D8 FF, which is "/9j/" in base64.
  if (!raw.startsWith('/9j/')) return null;
  return raw;
}
