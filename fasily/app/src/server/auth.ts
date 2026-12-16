import { pool } from "@/db/client";
import { normalisePhone } from "./phone";
import { verifyPassword } from "./password";
import { issueOtp, verifyOtp } from "./otp";
import type { UserKind } from "./session-core";

const MAX_FAILS = 5;
const FAIL_WINDOW_MIN = 15;

/** Step 1: phone + password. Only a correct password triggers an SMS code (second factor). */
export async function startPasswordLogin(
  kinds: UserKind[],
  phoneInput: string,
  password: string,
): Promise<{ ok: true; phone: string } | { ok: false; reason: "bad_credentials" | "locked" | "rate_limited" }> {
  const phone = normalisePhone(phoneInput);
  if (!phone) return { ok: false, reason: "bad_credentials" };
  const failKey = `pwfail:${phone}`;
  const fails = await pool.query(
    "select count(*)::int n from rate_events where key = $1 and at > now() - make_interval(mins => $2)",
    [failKey, FAIL_WINDOW_MIN],
  );
  if (fails.rows[0].n >= MAX_FAILS) return { ok: false, reason: "locked" };
  const r = await pool.query(
    "select password_hash from users where phone = $1 and kind = any($2::user_kind[]) and disabled_at is null",
    [phone, kinds],
  );
  const ok = r.rows[0] ? await verifyPassword(password, r.rows[0].password_hash) : false;
  if (!ok) {
    await pool.query("insert into rate_events (key) values ($1)", [failKey]);
    return { ok: false, reason: "bad_credentials" };
  }
  const sent = await issueOtp(phone, "login");
  if (!sent.ok) return { ok: false, reason: "rate_limited" };
  return { ok: true, phone };
}

/** Step 2: the SMS code. */
export async function finishPasswordLogin(
  kinds: UserKind[],
  phone: string,
  code: string,
): Promise<{ ok: true; userId: string } | { ok: false; reason: "otp_invalid" }> {
  const r = await pool.query("select id from users where phone = $1 and kind = any($2::user_kind[]) and disabled_at is null", [phone, kinds]);
  if (!r.rows[0] || !(await verifyOtp(phone, "login", code))) return { ok: false, reason: "otp_invalid" };
  return { ok: true, userId: r.rows[0].id };
}
