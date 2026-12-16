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
export async function changeSetting(input: {
  key: SettingKey;
  raw: string;
  actorUserId: string;
  otp: string;
}): Promise<{ ok: true } | { ok: false; error: "forbidden" | "otp_invalid" | "invalid_value" }> {
  const perm = isFinancialSetting(input.key) ? "settings.finance" : "settings.operations";
  if (!(await can(input.actorUserId, perm))) return { ok: false, error: "forbidden" };
  const value = parseSettingInput(input.key, input.raw);
  if (!SETTING_DEFAULTS[input.key].schema.safeParse(value).success) return { ok: false, error: "invalid_value" };
  const u = await pool.query("select phone from users where id = $1", [input.actorUserId]);
  if (!(await verifyOtp(u.rows[0].phone, "settings_2fa", input.otp))) return { ok: false, error: "otp_invalid" };
  await updateSetting(input.key, value, input.actorUserId);
  return { ok: true };
}
