// Firebase Cloud Messaging HTTP v1. https://firebase.google.com/docs/cloud-messaging/send-message
// Authenticates with a service account (OAuth 2.0 JWT bearer grant, RS256).
import { readFileSync } from 'node:fs';
import { createSign } from 'node:crypto';

const b64url = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

export function createPush({ config, db, log, fetchImpl = fetch }) {
  if (!config.FCM_SERVICE_ACCOUNT_FILE) return { enabled: false, async sendToUser() { return 0; } };
  const sa = JSON.parse(readFileSync(config.FCM_SERVICE_ACCOUNT_FILE, 'utf8'));
  let cached = null;

  async function accessToken() {
    const now = Math.floor(Date.now() / 1000);
    if (cached && cached.exp - 60 > now) return cached.token;
    const unsigned = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })}`;
    const sig = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
    const res = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`FCM auth failed: ${res.status} ${data.error ?? ''}`);
    cached = { token: data.access_token, exp: now + data.expires_in };
    return cached.token;
  }

  return {
    enabled: true,
    // Sends to every registered device of the user; removes tokens FCM reports as dead.
    async sendToUser(userId, { title, body, data = {} }) {
      const { rows } = await db.query('SELECT token FROM push_tokens WHERE user_id = $1', [userId]);
      if (!rows.length) return 0;
      const auth = `Bearer ${await accessToken()}`;
      let sent = 0;
      for (const { token } of rows) {
        const res = await fetchImpl(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
          method: 'POST',
          headers: { Authorization: auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: { token, notification: { title, body }, data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])) },
          }),
        });
        if (res.ok) { sent++; continue; }
        const err = await res.json().catch(() => ({}));
        if (res.status === 404 || err?.error?.details?.some?.((d) => d.errorCode === 'UNREGISTERED')) {
          await db.query('DELETE FROM push_tokens WHERE token = $1', [token]);
        } else {
          log.warn({ status: res.status }, 'FCM send failed');
        }
      }
      return sent;
    },
  };
}
