import { pool } from "@/db/client";

export const PERMISSIONS = [
  "verification.review",
  "accounts.suspend",
  "staff.manage",
  "settings.finance",
  "settings.operations",
  "finance.view_full_iban",
  "audit.view",
  "customers.view",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_LABELS: Record<Permission, string> = {
  "verification.review": "مراجعة طلبات التسجيل والتحقق",
  "accounts.suspend": "إيقاف الحسابات وإعادة تفعيلها",
  "staff.manage": "إدارة الموظفين وصلاحياتهم",
  "settings.finance": "تعديل الإعدادات المالية",
  "settings.operations": "تعديل الإعدادات التشغيلية",
  "finance.view_full_iban": "عرض الآيبان كاملاً",
  "audit.view": "عرض سجل العمليات",
  "customers.view": "عرض بيانات العملاء",
};

/** Owner: everything. Staff: only granted rows. Everyone else: nothing (D11). */
export async function can(userId: string, permission: Permission): Promise<boolean> {
  const r = await pool.query(
    `select u.kind, exists(select 1 from staff_permissions p where p.user_id = u.id and p.permission = $2) as granted
       from users u where u.id = $1 and u.disabled_at is null`,
    [userId, permission],
  );
  const x = r.rows[0];
  if (!x) return false;
  if (x.kind === "owner") return true;
  return x.kind === "staff" && x.granted;
}

export async function permissionsOf(userId: string): Promise<Permission[]> {
  const r = await pool.query("select kind from users where id = $1", [userId]);
  if (r.rows[0]?.kind === "owner") return [...PERMISSIONS];
  if (r.rows[0]?.kind !== "staff") return [];
  const p = await pool.query("select permission from staff_permissions where user_id = $1 order by permission", [userId]);
  return p.rows.map((x) => x.permission).filter((x): x is Permission => (PERMISSIONS as readonly string[]).includes(x));
}
