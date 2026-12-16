import { pool } from "./client";
import { SETTING_DEFAULTS } from "@/server/settings-catalog";

/** Inserts any missing setting with its initial value. Never overwrites a value the owner changed. */
export async function seedSettings() {
  for (const [key, def] of Object.entries(SETTING_DEFAULTS)) {
    await pool.query(
      "insert into settings (key, value) values ($1, $2::jsonb) on conflict (key) do nothing",
      [key, JSON.stringify(def.initial)],
    );
  }
}
