import { createHmac, timingSafeEqual } from "node:crypto";
import { pool } from "@/db/client";
import { normalisePhone } from "./phone";
import { verifyPassword } from "./password";
import { issueOtp, verifyOtp, type OtpPurpose } from "./otp";
import { config } from "./config";
import { PORTAL_KINDS, type Portal } from "./session-core";

export type PasswordPortal = Exclude<Portal, "customer">;

const MAX_FAILS = 5;
const FAIL_WINDOW_MIN = 15;
const CHALLENGE_MINUTES = 10;

/** Each portal's second factor has its own purpose: a customer sign-in code can never finish an owner sign-in. */
const PURPOSE: Record<PasswordPortal, OtpPurpose> = { partner: "partner_login", mufassal: "mufassal_login", owner: "owner_2fa" };

const sign = (body: string) => createHmac("sha256", config().sessionSecret).update(`login-challenge:${body}`).digest("base64url");

/** A server-signed record that this user passed the password step on this portal, valid for 10 minutes. */
function makeChallenge(userId: string, portal: PasswordPortal): string {
  const body = `${userId}.${portal}.${Date.now() + CHALLENGE_MINUTES * 60_000}`;
  return `${body}.${sign(body)}`;
}

function readChallenge(challenge: string, portal: PasswordPortal): string | null {
  const parts = String(challenge ?? "").split(".");
  if (parts.length !== 4) return null;
  const [userId, p, exp, mac] = parts;
  const expected = Buffer.from(sign(`${userId}.${p}.${exp}`));
  const got = Buffer.from(mac);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  if (p !== portal || !(Number(exp) > Date.now())) return null;
  return userId;
}

/** Step 1: phone + password. Only a correct password sends an SMS code and returns the challenge for step 2. */
export async function startPasswordLogin(
  portal: PasswordPortal,
  phoneInput: string,
  password: string,
): Promise<{ ok: true; phone: string; challenge: string } | { ok: false; reason: "bad_credentials" | "locked" | "rate_limited" }> {
  const phone = normalisePhone(phoneInput);
  if (!phone) return { ok: false, reason: "bad_credentials" };
  const failKey = `pwfail:${phone}`;
  const fails = await pool.query(
    "select count(*)::int n from rate_events where key = $1 and at > now() - make_interval(mins => $2)",
    [failKey, FAIL_WINDOW_MIN],
  );
  if (fails.rows[0].n >= MAX_FAILS) return { ok: false, reason: "locked" };
  const r = await pool.query(
    "select id, password_hash from users where phone = $1 and kind = any($2::user_kind[]) and disabled_at is null",
    [phone, PORTAL_KINDS[portal]],
  );
  const ok = r.rows[0] ? await verifyPassword(password, r.rows[0].password_hash) : false;
  if (!ok) {
    await pool.query("insert into rate_events (key) values ($1)", [failKey]);
    return { ok: false, reason: "bad_credentials" };
  }
  const sent = await issueOtp(phone, PURPOSE[portal]);
  if (!sent.ok) return { ok: false, reason: "rate_limited" };
  return { ok: true, phone, challenge: makeChallenge(r.rows[0].id, portal) };
}

/** Step 2: the SMS code, checked against the phone of the user named in the server-signed challenge. */
export async function finishPasswordLogin(
  portal: PasswordPortal,
  challenge: string,
  code: string,
): Promise<{ ok: true; userId: string } | { ok: false; reason: "otp_invalid" }> {
  const userId = readChallenge(challenge, portal);
  if (!userId) return { ok: false, reason: "otp_invalid" };
  const r = await pool.query("select id, phone from users where id = $1 and kind = any($2::user_kind[]) and disabled_at is null", [
    userId,
    PORTAL_KINDS[portal],
  ]);
  if (!r.rows[0] || !(await verifyOtp(r.rows[0].phone, PURPOSE[portal], code))) return { ok: false, reason: "otp_invalid" };
  return { ok: true, userId: r.rows[0].id };
}
