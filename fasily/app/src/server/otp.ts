import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { pool } from "@/db/client";
import { getSmsProvider } from "./sms";
import { config } from "./config";

export type OtpPurpose = "register" | "login" | "partner_login" | "mufassal_login" | "owner_2fa" | "settings_2fa";

const TTL_MINUTES = 5;
const MAX_ATTEMPTS = 5;
const MAX_SENDS = 3;
const SEND_WINDOW_MINUTES = 10;

function hash(phone: string, purpose: string, code: string) {
  return createHash("sha256").update(`${config().sessionSecret}:${phone}:${purpose}:${code}`).digest("hex");
}

export async function issueOtp(
  phone: string,
  purpose: OtpPurpose,
): Promise<{ ok: true } | { ok: false; reason: "rate_limited" }> {
  // Each purpose has its own send budget, so a settings code never eats into a sign-in attempt.
  const key = `otp:${phone}:${purpose}`;
  const recent = await pool.query(
    "select count(*)::int as n from rate_events where key = $1 and at > now() - make_interval(mins => $2)",
    [key, SEND_WINDOW_MINUTES],
  );
  if (recent.rows[0].n >= MAX_SENDS) return { ok: false, reason: "rate_limited" };
  await pool.query("insert into rate_events (key) values ($1)", [key]);

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  // A new code replaces any earlier unused one for the same purpose.
  await pool.query(
    "update otp_codes set consumed_at = now() where phone = $1 and purpose = $2 and consumed_at is null",
    [phone, purpose],
  );
  await pool.query(
    "insert into otp_codes (phone, purpose, code_hash, expires_at) values ($1, $2, $3, now() + make_interval(mins => $4))",
    [phone, purpose, hash(phone, purpose, code), TTL_MINUTES],
  );
  await getSmsProvider().sendOtp(phone, code);
  return { ok: true };
}

export async function verifyOtp(phone: string, purpose: OtpPurpose, code: string): Promise<boolean> {
  const r = await pool.query(
    `update otp_codes set attempts = attempts + 1
      where id = (select id from otp_codes where phone = $1 and purpose = $2 and consumed_at is null
                   order by created_at desc limit 1)
      returning id, code_hash, attempts, expires_at`,
    [phone, purpose],
  );
  const row = r.rows[0];
  if (!row) return false;
  if (row.attempts > MAX_ATTEMPTS || new Date(row.expires_at) <= new Date()) return false;
  const expected = Buffer.from(row.code_hash, "hex");
  const got = Buffer.from(hash(phone, purpose, String(code ?? "").trim()), "hex");
  if (!timingSafeEqual(expected, got)) return false;
  const consumed = await pool.query("update otp_codes set consumed_at = now() where id = $1 and consumed_at is null", [
    row.id,
  ]);
  return consumed.rowCount === 1;
}
