// Platform settings editable by the super admin (defaults come from the environment).
export const SETTING_KEYS = ['commission_bps', 'mufassal_payout_halalas', 'mufassal_radius_km'];

export async function getSettings(db, config) {
  const { rows } = await db.query('SELECT key, value FROM platform_settings WHERE key = ANY($1)', [SETTING_KEYS]);
  const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    commission_bps: stored.commission_bps ?? config.COMMISSION_BPS,
    mufassal_payout_halalas: stored.mufassal_payout_halalas ?? config.MUFASSAL_PAYOUT_HALALAS,
    mufassal_radius_km: stored.mufassal_radius_km ?? config.MUFASSAL_RADIUS_KM,
  };
}
