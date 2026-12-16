// Accounts: phone OTP sign-in / sign-up, sessions (refresh tokens), profile, email
// verification and delivery addresses.
//
// Only customers, partners (stores) and Al-Mufassal can sign up. Admin staff accounts
// are created by the super admin; the first super admin by scripts/create-super-admin.js.
import { z } from 'zod';
import { createSigner, createVerifier } from 'fast-jwt';
import { withTransaction } from '../../db/pool.js';
import { AppError, badRequest, conflict, forbidden, notFound, unauthorized } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { safeEqual } from '../../lib/crypto.js';
import { normalizeSaudiMobile, randomDigits, randomToken, sha256 } from '../../lib/secure.js';
import { parse, uuidParam } from '../../lib/validate.js';

const phoneField = z.string().max(20).transform((v, ctx) => {
  const p = normalizeSaudiMobile(v);
  if (!p) ctx.addIssue({ code: 'custom', message: 'Enter a Saudi mobile number (05XXXXXXXX)' });
  return p;
});
const fullName = z.string().trim().min(5).max(100).regex(/^[\p{L}\s.'-]+$/u, 'Letters only')
  .refine((v) => v.split(/\s+/).length >= 2, 'Enter your full name (first and last name)');

export function presentMe(u) {
  return {
    id: u.id,
    role: u.role,
    status: u.status,
    full_name: u.full_name,
    phone: u.phone,
    email: u.email,
    email_verified: Boolean(u.email_verified_at),
    permissions: u.role === 'admin' ? u.permissions : undefined,
  };
}

export async function authRoutes(app, { db, config, sms, mailer }) {
  const regSigner = createSigner({ key: `${config.JWT_SECRET}:registration`, expiresIn: 15 * 60_000, aud: 'fasily-registration' });
  const regVerifier = createVerifier({ key: `${config.JWT_SECRET}:registration`, allowedAud: 'fasily-registration', algorithms: ['HS256'] });
  const codeHash = (phone, code) => sha256(`${phone}:${code}:${config.JWT_SECRET}`);

  async function issueSession(c, user, req, deviceLabel) {
    const refresh = randomToken(32);
    const { rows } = await c.query(
      `INSERT INTO sessions (user_id, token_hash, device_label, ip, expires_at)
       VALUES ($1, $2, $3, $4, now() + make_interval(days => $5)) RETURNING id, expires_at`,
      [user.id, sha256(refresh), deviceLabel ?? null, req.ip, config.REFRESH_TOKEN_TTL_DAYS],
    );
    const access = app.jwt.sign({ sub: user.id, sid: rows[0].id }, { expiresIn: config.ACCESS_TOKEN_TTL_SECONDS });
    return {
      access_token: access,
      token_type: 'Bearer',
      expires_in: config.ACCESS_TOKEN_TTL_SECONDS,
      refresh_token: refresh,
      refresh_expires_at: rows[0].expires_at,
      user: presentMe(user),
    };
  }

  // 1) Send a code. The response is the same whether or not an account exists.
  app.post('/v1/auth/otp/request', {
    config: { rateLimit: { max: 10, timeWindow: '10 minutes' } },
  }, async (req) => {
    const { phone } = parse(z.object({ phone: phoneField }), req.body);
    const recent = (await db.query(
      `SELECT count(*)::int AS n, max(created_at) AS last FROM otp_codes WHERE phone = $1 AND created_at > now() - interval '15 minutes'`,
      [phone],
    )).rows[0];
    if (recent.n >= 3) throw new AppError(429, 'too_many_codes', 'Too many codes requested. Try again later.');
    if (recent.last && Date.now() - new Date(recent.last).getTime() < 60_000) {
      throw new AppError(429, 'wait_before_resend', 'Wait a minute before requesting another code');
    }
    const code = randomDigits(6);
    await db.query(`UPDATE otp_codes SET consumed_at = now() WHERE phone = $1 AND consumed_at IS NULL`, [phone]);
    await db.query(
      `INSERT INTO otp_codes (phone, code_hash, expires_at, ip) VALUES ($1, $2, now() + make_interval(secs => $3), $4)`,
      [phone, codeHash(phone, code), config.OTP_TTL_SECONDS, req.ip],
    );
    await sms.send(phone, `رمز التحقق في فصلي: ${code}\nلا تشاركه مع أي شخص.\nFASILY code: ${code}`);
    return { sent: true, expires_in: config.OTP_TTL_SECONDS };
  });

  // 2) Verify the code. Existing account → tokens. New number → registration_token.
  app.post('/v1/auth/otp/verify', {
    config: { rateLimit: { max: 20, timeWindow: '10 minutes' } },
  }, async (req) => {
    const body = parse(z.object({ phone: phoneField, code: z.string().regex(/^\d{6}$/), device_label: z.string().max(80).optional() }), req.body);
    return withTransaction(db, async (c) => {
      const otp = (await c.query(
        `SELECT * FROM otp_codes WHERE phone = $1 AND consumed_at IS NULL AND expires_at > now()
         ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [body.phone],
      )).rows[0];
      if (!otp) throw badRequest('invalid_code', 'The code is wrong or expired');
      const attempts = otp.attempts + 1;
      const ok = safeEqual(otp.code_hash, codeHash(body.phone, body.code));
      await c.query(
        `UPDATE otp_codes SET attempts = $2::int, consumed_at = CASE WHEN $3::boolean OR $2::int >= $4::int THEN now() ELSE NULL END WHERE id = $1`,
        [otp.id, attempts, ok, config.OTP_MAX_ATTEMPTS],
      );
      if (!ok) return { _error: attempts >= config.OTP_MAX_ATTEMPTS ? 'too_many' : 'invalid' };
      const user = (await c.query('SELECT * FROM users WHERE phone = $1', [body.phone])).rows[0];
      if (!user) return { registration_required: true, registration_token: regSigner({ phone: body.phone }) };
      if (user.status !== 'active') throw forbidden('This account is suspended');
      if (!user.phone_verified_at) await c.query('UPDATE users SET phone_verified_at = now() WHERE id = $1', [user.id]);
      await audit(c, { actor: user, action: 'auth.login', entityType: 'user', entityId: user.id, ip: req.ip });
      return issueSession(c, user, req, body.device_label);
    }).then((r) => {
      // Wrong code: the attempt counter must be committed, so the error is thrown after the transaction.
      if (r._error === 'too_many') throw new AppError(429, 'too_many_attempts', 'Too many wrong attempts. Request a new code.');
      if (r._error) throw badRequest('invalid_code', 'The code is wrong or expired');
      return r;
    });
  });

  // 3) Create the account for a verified number.
  app.post('/v1/auth/register', {
    config: { rateLimit: { max: 10, timeWindow: '10 minutes' } },
  }, async (req, reply) => {
    const body = parse(z.object({
      registration_token: z.string().min(10),
      role: z.enum(['customer', 'partner', 'mufassal']),
      full_name: fullName,
      email: z.email().max(200).optional(),
      device_label: z.string().max(80).optional(),
      accept_terms: z.literal(true),
    }), req.body);
    let phone;
    try {
      ({ phone } = regVerifier(body.registration_token));
    } catch {
      throw unauthorized('Registration expired, verify your phone again');
    }
    const result = await withTransaction(db, async (c) => {
      const exists = await c.query('SELECT 1 FROM users WHERE phone = $1', [phone]);
      if (exists.rowCount) throw conflict('account_exists', 'An account already exists for this number');
      const user = (await c.query(
        `INSERT INTO users (role, full_name, phone, email, phone_verified_at) VALUES ($1, $2, $3, $4, now()) RETURNING *`,
        [body.role, body.full_name, phone, body.email?.toLowerCase() ?? null],
      )).rows[0];
      await audit(c, { actor: user, action: 'auth.registered', entityType: 'user', entityId: user.id, details: { role: body.role }, ip: req.ip });
      return issueSession(c, user, req, body.device_label);
    });
    return reply.code(201).send(result);
  });

  // Rotates the refresh token. Reusing an old (rotated) token revokes every session of
  // the account, since it means the token was copied.
  app.post('/v1/auth/refresh', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const { refresh_token, device_label } = parse(z.object({ refresh_token: z.string().min(20).max(200), device_label: z.string().max(80).optional() }), req.body);
    return withTransaction(db, async (c) => {
      const s = (await c.query('SELECT * FROM sessions WHERE token_hash = $1 FOR UPDATE', [sha256(refresh_token)])).rows[0];
      if (!s) throw unauthorized('Invalid refresh token');
      if (s.revoked_at) {
        await c.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [s.user_id]);
        await audit(c, { action: 'auth.refresh_reuse', entityType: 'user', entityId: s.user_id, ip: req.ip });
        return { _reuse: true };
      }
      if (new Date(s.expires_at) <= new Date()) throw unauthorized('Session expired');
      const user = (await c.query('SELECT * FROM users WHERE id = $1', [s.user_id])).rows[0];
      if (user.status !== 'active') throw forbidden('This account is suspended');
      await c.query('UPDATE sessions SET revoked_at = now() WHERE id = $1', [s.id]);
      return issueSession(c, user, req, device_label ?? s.device_label);
    }).then((r) => {
      if (r._reuse) throw unauthorized('Session revoked, please sign in again');
      return r;
    });
  });

  app.post('/v1/auth/logout', { preHandler: app.authenticate }, async (req) => {
    await db.query('UPDATE sessions SET revoked_at = now() WHERE id = $1', [req.user.session_id]);
    return { ok: true };
  });

  app.get('/v1/me', { preHandler: app.authenticate }, async (req) => presentMe(req.user));

  app.patch('/v1/me', { preHandler: app.authenticate }, async (req) => {
    const body = parse(z.object({ full_name: fullName }), req.body);
    const u = (await db.query('UPDATE users SET full_name = $2, updated_at = now() WHERE id = $1 RETURNING *', [req.user.id, body.full_name])).rows[0];
    await audit(db, { actor: req.user, action: 'user.profile_updated', entityType: 'user', entityId: u.id, ip: req.ip });
    return presentMe(u);
  });

  app.get('/v1/me/sessions', { preHandler: app.authenticate }, async (req) => {
    const { rows } = await db.query(
      `SELECT id, device_label, ip, created_at, last_used_at, expires_at FROM sessions
        WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now() ORDER BY created_at DESC`,
      [req.user.id],
    );
    return { sessions: rows.map((s) => ({ ...s, current: s.id === req.user.session_id })) };
  });

  app.delete('/v1/me/sessions/:id', { preHandler: app.authenticate }, async (req) => {
    const r = await db.query('UPDATE sessions SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL', [uuidParam(req.params.id, 'Session'), req.user.id]);
    if (!r.rowCount) throw notFound('Session');
    return { ok: true };
  });

  // Email verification: a one-time link valid for 24 hours.
  app.post('/v1/me/email', { preHandler: app.authenticate, config: { rateLimit: { max: 5, timeWindow: '1 hour' } } }, async (req) => {
    const { email } = parse(z.object({ email: z.email().max(200) }), req.body);
    const lower = email.toLowerCase();
    const taken = await db.query('SELECT 1 FROM users WHERE lower(email) = $1 AND email_verified_at IS NOT NULL AND id <> $2', [lower, req.user.id]);
    if (taken.rowCount) throw conflict('email_taken', 'This email is used by another account');
    if (!config.EMAIL_VERIFY_URL) throw new AppError(503, 'email_unavailable', 'Email verification is not configured');
    const token = randomToken(32);
    await db.query('UPDATE users SET email = $2, email_verified_at = NULL, updated_at = now() WHERE id = $1', [req.user.id, lower]);
    await db.query(
      `INSERT INTO email_verifications (user_id, email, token_hash, expires_at) VALUES ($1, $2, $3, now() + interval '24 hours')`,
      [req.user.id, lower, sha256(token)],
    );
    const link = `${config.EMAIL_VERIFY_URL}?token=${encodeURIComponent(token)}`;
    await mailer.send({
      to: lower,
      subject: 'FASILY | فَصْلِي — تأكيد البريد الإلكتروني',
      text: `لتأكيد بريدك الإلكتروني في فصلي افتح الرابط:\n${link}\n\nConfirm your FASILY email:\n${link}\n\nإذا لم تطلب ذلك فتجاهل الرسالة.`,
    });
    return { sent: true };
  });

  app.post('/v1/auth/email/verify', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req) => {
    const { token } = parse(z.object({ token: z.string().min(20).max(200) }), req.body);
    return withTransaction(db, async (c) => {
      const v = (await c.query(
        'SELECT * FROM email_verifications WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() FOR UPDATE',
        [sha256(token)],
      )).rows[0];
      if (!v) throw badRequest('invalid_token', 'The link is invalid or expired');
      await c.query('UPDATE email_verifications SET used_at = now() WHERE id = $1', [v.id]);
      const u = await c.query(
        `UPDATE users SET email_verified_at = now(), updated_at = now() WHERE id = $1 AND lower(email) = $2 RETURNING id`,
        [v.user_id, v.email],
      );
      if (!u.rowCount) throw badRequest('email_changed', 'The email was changed after this link was sent');
      await c.query(
        `UPDATE verification_checks SET status = 'passed', method = 'email_link', checked_at = now(), evidence = $2
          WHERE check_type = 'email' AND status = 'pending'
            AND ((subject_type = 'mufassal' AND subject_id = $1)
              OR (subject_type = 'store' AND subject_id IN (SELECT id FROM stores WHERE owner_user_id = $1)))`,
        [v.user_id, { email: v.email }],
      );
      await audit(c, { action: 'user.email_verified', entityType: 'user', entityId: v.user_id });
      return { verified: true };
    });
  });

  // ---- Addresses (customers) ----
  const address = z.object({
    label: z.string().max(40).optional(),
    city: z.string().trim().min(2).max(60),
    district: z.string().trim().min(2).max(80),
    street: z.string().trim().min(2).max(120),
    building_no: z.string().max(10).optional(),
    postal_code: z.string().regex(/^\d{5}$/).optional(),
    additional_no: z.string().max(10).optional(),
    short_address: z.string().regex(/^[A-Za-z]{4}\d{4}$/).optional(),
    details: z.string().max(300).optional(),
    lat: z.number().min(16).max(33).optional(),   // Saudi Arabia bounding box
    lng: z.number().min(34).max(56).optional(),
    is_default: z.boolean().optional(),
  });

  app.get('/v1/me/addresses', { preHandler: app.requireRole('customer') }, async (req) => {
    const { rows } = await db.query('SELECT * FROM addresses WHERE user_id = $1 AND deleted_at IS NULL ORDER BY is_default DESC, created_at DESC', [req.user.id]);
    return { addresses: rows.map(({ user_id: _u, deleted_at: _d, ...a }) => a) };
  });

  app.post('/v1/me/addresses', { preHandler: app.requireRole('customer') }, async (req, reply) => {
    const a = parse(address, req.body);
    const row = await withTransaction(db, async (c) => {
      const count = (await c.query('SELECT count(*)::int AS n FROM addresses WHERE user_id = $1 AND deleted_at IS NULL', [req.user.id])).rows[0].n;
      if (count >= 20) throw conflict('too_many_addresses', 'You can save up to 20 addresses');
      const makeDefault = a.is_default || count === 0;
      if (makeDefault) await c.query('UPDATE addresses SET is_default = false WHERE user_id = $1', [req.user.id]);
      return (await c.query(
        `INSERT INTO addresses (user_id, label, city, district, street, building_no, postal_code, additional_no, short_address, details, lat, lng, is_default)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
        [req.user.id, a.label ?? null, a.city, a.district, a.street, a.building_no ?? null, a.postal_code ?? null, a.additional_no ?? null,
          a.short_address?.toUpperCase() ?? null, a.details ?? null, a.lat ?? null, a.lng ?? null, makeDefault],
      )).rows[0];
    });
    const { user_id: _u, deleted_at: _d, ...out } = row;
    return reply.code(201).send(out);
  });

  app.delete('/v1/me/addresses/:id', { preHandler: app.requireRole('customer') }, async (req) => {
    const r = await db.query('UPDATE addresses SET deleted_at = now(), is_default = false WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL', [uuidParam(req.params.id, 'Address'), req.user.id]);
    if (!r.rowCount) throw notFound('Address');
    return { ok: true };
  });

  // ---- Push notification device tokens (FCM) ----
  app.post('/v1/me/push-tokens', { preHandler: app.authenticate }, async (req) => {
    const b = parse(z.object({ token: z.string().min(20).max(4096), platform: z.enum(['ios', 'android', 'web']) }), req.body);
    await db.query(
      `INSERT INTO push_tokens (token, user_id, platform) VALUES ($1, $2, $3)
       ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform`,
      [b.token, req.user.id, b.platform],
    );
    return { ok: true };
  });
  app.delete('/v1/me/push-tokens', { preHandler: app.authenticate }, async (req) => {
    const b = parse(z.object({ token: z.string().min(20).max(4096) }), req.body);
    await db.query('DELETE FROM push_tokens WHERE token = $1 AND user_id = $2', [b.token, req.user.id]);
    return { ok: true };
  });

  // ---- In-app notifications ----
  app.get('/v1/notifications', { preHandler: app.authenticate }, async (req) => {
    const q = parse(z.object({ before: z.coerce.number().int().positive().optional(), unread: z.enum(['true', 'false']).optional() }), req.query);
    const { rows } = await db.query(
      `SELECT id, type, title_ar, title_en, body_ar, body_en, data, read_at, created_at FROM notifications
        WHERE user_id = $1 AND ($2::bigint IS NULL OR id < $2) AND ($3::boolean IS NOT TRUE OR read_at IS NULL)
        ORDER BY id DESC LIMIT 50`,
      [req.user.id, q.before ?? null, q.unread === 'true'],
    );
    const unread = (await db.query('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [req.user.id])).rows[0].n;
    return { notifications: rows, unread };
  });
  app.post('/v1/notifications/read', { preHandler: app.authenticate }, async (req) => {
    const b = parse(z.object({ ids: z.array(z.number().int().positive()).max(200).optional() }), req.body);
    await db.query(
      `UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL AND ($2::bigint[] IS NULL OR id = ANY($2))`,
      [req.user.id, b.ids ?? null],
    );
    return { ok: true };
  });
}
