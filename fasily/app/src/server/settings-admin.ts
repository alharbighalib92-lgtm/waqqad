import { pool } from "@/db/client";
import { can } from "./access-core";
import { verifyOtp } from "./otp";
import { updateSetting } from "./settings";
import { SETTING_DEFAULTS, isFinancialSetting, type SettingKey } from "./settings-catalog";
import { toAsciiDigits } from "./digits";

/** Converts what the owner typed into the stored value for the setting's unit (percent → rate etc.). */
export function parseSettingInput(key: SettingKey, raw: string): unknown {
  const def = SETTING_DEFAULTS[key];
  const s = toAsciiDigits(raw ?? "").trim();
  switch (def.unit) {
    case "bool":
      return s === "on" || s === "true" || s === "1";
    case "percent":
      return s === "" ? NaN : Number(s) / 100;
    case "days":
      return s.split(/[,،\s]+/).filter(Boolean).map(Number);
    default:
      if (s === "" && def.initial === null) return null;
      return s === "" ? NaN : Number(s);
  }
}

/** Owner-portal setting change: permission by group, fresh SMS code (D30), then audited update (D24). */
export const STEP_UP_MINUTES = 10;

/** True when this session verified a settings code within the last STEP_UP_MINUTES. */
export async function stepUpActive(sessionId: string): Promise<boolean> {
  if (!sessionId) return false;
  const r = await pool.query("select 1 from rate_events where key = $1 and at > now() - make_interval(mins => $2) limit 1", [
    `stepup:${sessionId}`,
    STEP_UP_MINUTES,
  ]);
  return (r.rowCount ?? 0) > 0;
}

export async function changeSetting(input: {
  key: SettingKey;
  raw: string;
  actorUserId: string;
  /** The owner-portal session making the change: one verified code covers it for STEP_UP_MINUTES. */
  sessionId: string;
  otp: string;
}): Promise<{ ok: true } | { ok: false; error: "forbidden" | "otp_invalid" | "invalid_value" }> {
  const perm = isFinancialSetting(input.key) ? "settings.finance" : "settings.operations";
  if (!(await can(input.actorUserId, perm))) return { ok: false, error: "forbidden" };
  const value = parseSettingInput(input.key, input.raw);
  if (!SETTING_DEFAULTS[input.key].schema.safeParse(value).success) return { ok: false, error: "invalid_value" };
  if (!(await stepUpActive(input.sessionId))) {
    const u = await pool.query("select phone from users where id = $1", [input.actorUserId]);
    if (!(await verifyOtp(u.rows[0].phone, "settings_2fa", input.otp))) return { ok: false, error: "otp_invalid" };
    await pool.query("insert into rate_events (key) values ($1)", [`stepup:${input.sessionId}`]);
  }
  await updateSetting(input.key, value, input.actorUserId);
  return { ok: true };
}
