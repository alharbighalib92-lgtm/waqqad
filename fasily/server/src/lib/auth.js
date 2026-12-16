// Server-side authentication and role checks.
//
// Access tokens are JWTs (HS256) issued by the FASILY auth service after phone OTP.
// Claims: sub = user id. Role, status and permissions are read from the database on
// every request so a suspension or role change takes effect immediately; the token's
// own claims are never trusted for authorization.
import { unauthorized, forbidden } from './errors.js';

export function registerAuth(app, { db }) {

  app.decorate('authenticate', async (request) => {
    try {
      await request.jwtVerify();
    } catch {
      throw unauthorized('Invalid or expired access token');
    }
    const { rows } = await db.query(
      'SELECT id, role, status, full_name, phone_verified_at, permissions FROM users WHERE id = $1',
      [request.user.sub],
    );
    const u = rows[0];
    if (!u) throw unauthorized('Account not found');
    if (u.status !== 'active') throw forbidden('This account is suspended');
    if (u.role === 'customer' && !u.phone_verified_at) throw forbidden('Verify your phone number first');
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
    const u = request.user;
    if (u.role === 'super_admin') return;
    if (u.role !== 'admin' || !u.permissions.includes(permission)) throw forbidden();
  });
}
