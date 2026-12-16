// Server-side authentication and role checks.
//
// Access tokens are short-lived JWTs (HS256) issued by /v1/auth after phone OTP, with
// claims sub (user id) and sid (session id). On every request the user and the session
// are re-read from the database, so logout, session revocation, suspension and role or
// permission changes take effect immediately; token claims are never trusted for
// authorization.
import { unauthorized, forbidden } from './errors.js';
import { hasPermission } from './permissions.js';
import { sha256 } from './secure.js';

export function registerAuth(app, { db }) {
  app.decorate('authenticate', async (request) => {
    try {
      await request.jwtVerify();
    } catch {
      throw unauthorized('Invalid or expired access token');
    }
    const { sub, sid } = request.user;
    if (!sid) throw unauthorized('Invalid access token');
    const { rows } = await db.query(
      `SELECT u.id, u.role, u.status, u.full_name, u.phone, u.email, u.phone_verified_at, u.email_verified_at, u.permissions, s.id AS session_id
         FROM users u JOIN sessions s ON s.user_id = u.id
        WHERE u.id = $1 AND s.id = $2 AND s.revoked_at IS NULL AND s.expires_at > now()`,
      [sub, sid],
    );
    const u = rows[0];
    if (!u) throw unauthorized('Session expired, please sign in again');
    if (u.status !== 'active') throw forbidden('This account is suspended');
    if (!u.phone_verified_at) throw forbidden('Verify your phone number first');
    request.user = u;
  });

  // preHandler factory: authenticate, then require one of the roles.
  app.decorate('requireRole', (...roles) => async (request) => {
    await app.authenticate(request);
    if (!roles.includes(request.user.role)) throw forbidden();
  });

  // Admin staff need an explicit permission; super_admin has every permission.
  app.decorate('requirePermission', (permission) => async (request) => {
    await app.authenticate(request);
    if (!hasPermission(request.user, permission)) throw forbidden();
  });

  // SUNMI store devices: "Authorization: Device <token>". The device must not be revoked
  // and its store must still be approved.
  app.decorate('authenticateDevice', async (request) => {
    const m = /^Device ([A-Za-z0-9_-]{20,200})$/.exec(request.headers.authorization ?? '');
    if (!m) throw unauthorized('Device token required');
    const { rows } = await db.query(
      `SELECT d.id, d.store_id, d.serial, s.status AS store_status, s.owner_user_id
         FROM store_devices d JOIN stores s ON s.id = d.store_id
        WHERE d.token_hash = $1 AND d.revoked_at IS NULL`,
      [sha256(m[1])],
    );
    const d = rows[0];
    if (!d) throw unauthorized('This device is not paired');
    if (d.store_status !== 'approved') throw forbidden('The store is not active');
    await db.query('UPDATE store_devices SET last_seen_at = now() WHERE id = $1', [d.id]);
    request.device = d;
  });
}
