import { pool } from "@/db/client";
import { audit } from "./audit";
import { withTx } from "./tx";
import { SETTING_DEFAULTS, type SettingKey, type SettingValue } from "./settings-catalog";

export async function getSetting<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
  const r = await pool.query("select value from settings where key = $1", [key]);
  if (r.rowCount === 0) throw new Error(`setting ${key} missing; run migrations`);
  return r.rows[0].value as SettingValue<K>;
}

export async function getAllSettings(): Promise<Record<SettingKey, unknown>> {
  const r = await pool.query("select key, value from settings");
  return Object.fromEntries(r.rows.map((x) => [x.key, x.value])) as Record<SettingKey, unknown>;
}

/** Validates, stores, and records old/new/actor in history and the audit log, atomically (D24). */
export async function updateSetting(key: SettingKey, value: unknown, actorUserId: string): Promise<void> {
  const parsed = SETTING_DEFAULTS[key].schema.parse(value);
  await withTx(async (c) => {
    const cur = await c.query("select value from settings where key = $1 for update", [key]);
    const oldValue = cur.rows[0]?.value ?? null;
    await c.query("update settings set value = $2::jsonb, updated_at = now(), updated_by = $3 where key = $1", [
      key,
      JSON.stringify(parsed),
      actorUserId,
    ]);
    await c.query(
      "insert into settings_history (key, old_value, new_value, actor_user_id) values ($1, $2::jsonb, $3::jsonb, $4)",
      [key, JSON.stringify(oldValue), JSON.stringify(parsed), actorUserId],
    );
    await audit({ actorUserId, action: "settings.update", entity: "setting", entityId: key, meta: { old: oldValue, new: parsed } }, c);
  });
}

export type SettingHistoryRow = { key: string; oldValue: unknown; newValue: unknown; actorUserId: string; actorName: string; at: Date };

export async function listSettingHistory(key?: SettingKey): Promise<SettingHistoryRow[]> {
  const r = await pool.query(
    `select h.key, h.old_value, h.new_value, h.actor_user_id, u.full_name, h.at
       from settings_history h join users u on u.id = h.actor_user_id
      where ($1::text is null or h.key = $1) order by h.at desc, h.id desc limit 200`,
    [key ?? null],
  );
  return r.rows.map((x) => ({
    key: x.key,
    oldValue: x.old_value,
    newValue: x.new_value,
    actorUserId: x.actor_user_id,
    actorName: x.full_name,
    at: x.at,
  }));
}
