import { createHash, randomBytes } from "node:crypto";
import { pool } from "@/db/client";

export type Portal = "customer" | "partner" | "mufassal" | "owner";
export type UserKind = "customer" | "partner" | "mufassal" | "staff" | "owner";
export type SessionUser = { id: string; kind: UserKind; fullName: string; phone: string };

/** Which kinds of user may hold a session in each portal (D10: portals never share sessions). */
export const PORTAL_KINDS: Record<Portal, UserKind[]> = {
  customer: ["customer"],
  partner: ["partner"],
  mufassal: ["mufassal"],
  owner: ["owner", "staff"],
};

export const SESSION_HOURS: Record<Portal, number> = { customer: 24 * 30, partner: 24 * 14, mufassal: 24 * 14, owner: 12 };

const sha = (t: string) => createHash("sha256").update(t).digest("hex");

export async function issueSessionToken(userId: string, portal: Portal): Promise<string> {
  const u = await pool.query("select kind from users where id = $1 and disabled_at is null", [userId]);
  if (!u.rows[0] || !PORTAL_KINDS[portal].includes(u.rows[0].kind)) throw new Error("user cannot sign in to this portal");
  const token = randomBytes(32).toString("base64url");
  await pool.query(
    "insert into sessions (token_hash, user_id, portal, expires_at) values ($1, $2, $3, now() + make_interval(hours => $4))",
    [sha(token), userId, portal, SESSION_HOURS[portal]],
  );
  return token;
}

export async function lookupSession(
  token: string | undefined,
  portal: Portal,
): Promise<{ user: SessionUser; sessionId: string } | null> {
  if (!token) return null;
  const r = await pool.query(
    `select s.id as sid, u.id, u.kind, u.full_name, u.phone from sessions s join users u on u.id = s.user_id
      where s.token_hash = $1 and s.portal = $2 and s.revoked_at is null and s.expires_at > now() and u.disabled_at is null`,
    [sha(token), portal],
  );
  const x = r.rows[0];
  if (!x || !PORTAL_KINDS[portal].includes(x.kind)) return null;
  return { sessionId: x.sid, user: { id: x.id, kind: x.kind, fullName: x.full_name, phone: x.phone } };
}

export async function revokeSessionToken(token: string) {
  await pool.query("update sessions set revoked_at = now() where token_hash = $1", [sha(token)]);
}

export async function revokeAllSessionsForUser(userId: string) {
  await pool.query("update sessions set revoked_at = now() where user_id = $1 and revoked_at is null", [userId]);
}
