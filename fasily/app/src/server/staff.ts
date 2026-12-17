import { pool } from "@/db/client";
import { normalisePhone } from "./phone";
import { hashPassword, isStrongPassword } from "./password";
import { audit } from "./audit";
import { withTx } from "./tx";
import { PERMISSIONS, type Permission } from "./access-core";
import { revokeAllSessionsForUser } from "./session-core";

type NewPerson = { fullName: string; phone: string; password: string; email?: string };
type Result = { ok: true; userId: string } | { ok: false; error: string };

function validate(p: NewPerson): string | null {
  if ((p.fullName ?? "").trim().length < 2) return "invalid_name";
  if (!normalisePhone(p.phone)) return "invalid_phone";
  if (!isStrongPassword(p.password)) return "weak_password";
  return null;
}

/** Spec §3 and D11: only the owner adds staff and grants or withdraws their permissions. No permission delegates this. */
async function isOwner(userId: string): Promise<boolean> {
  const r = await pool.query("select 1 from users where id = $1 and kind = 'owner' and disabled_at is null", [userId]);
  return (r.rowCount ?? 0) > 0;
}

/** Command-line only (scripts/create-owner.ts). There is exactly one owner (D11). */
export async function createOwner(p: NewPerson): Promise<Result> {
  const err = validate(p);
  if (err) return { ok: false, error: err };
  if ((await pool.query("select 1 from users where kind = 'owner'")).rowCount) return { ok: false, error: "owner_exists" };
  const r = await pool.query(
    "insert into users (kind, full_name, phone, email, password_hash) values ('owner', $1, $2, $3, $4) returning id",
    [p.fullName.trim(), normalisePhone(p.phone), p.email ?? null, await hashPassword(p.password)],
  );
  await audit({ actorUserId: r.rows[0].id, action: "owner.create", entity: "user", entityId: r.rows[0].id });
  return { ok: true, userId: r.rows[0].id };
}

export async function createStaff(p: NewPerson, actorUserId: string): Promise<Result> {
  if (!(await isOwner(actorUserId))) return { ok: false, error: "forbidden" };
  const err = validate(p);
  if (err) return { ok: false, error: err };
  const phone = normalisePhone(p.phone)!;
  if ((await pool.query("select 1 from users where kind in ('staff','owner') and phone = $1", [phone])).rowCount)
    return { ok: false, error: "phone_taken" };
  const r = await pool.query(
    "insert into users (kind, full_name, phone, email, password_hash) values ('staff', $1, $2, $3, $4) returning id",
    [p.fullName.trim(), phone, p.email ?? null, await hashPassword(p.password)],
  );
  await audit({ actorUserId, action: "staff.create", entity: "user", entityId: r.rows[0].id });
  return { ok: true, userId: r.rows[0].id };
}

async function isStaff(userId: string) {
  return (await pool.query("select 1 from users where id = $1 and kind = 'staff'", [userId])).rowCount === 1;
}

/** Replaces a staff member's permissions with exactly this set. */
export async function setStaffPermissions(
  userId: string,
  permissions: string[],
  actorUserId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await isOwner(actorUserId))) return { ok: false, error: "forbidden" };
  if (!(await isStaff(userId))) return { ok: false, error: "not_staff" };
  const valid = [...new Set(permissions)].filter((p): p is Permission => (PERMISSIONS as readonly string[]).includes(p));
  await withTx(async (c) => {
    const before = await c.query("select permission from staff_permissions where user_id = $1 order by permission", [userId]);
    await c.query("delete from staff_permissions where user_id = $1", [userId]);
    for (const p of valid) {
      await c.query("insert into staff_permissions (user_id, permission, granted_by) values ($1, $2, $3)", [userId, p, actorUserId]);
    }
    await audit(
      { actorUserId, action: "staff.permissions", entity: "user", entityId: userId, meta: { old: before.rows.map((x) => x.permission), new: valid.sort() } },
      c,
    );
  });
  return { ok: true };
}

export async function setStaffDisabled(userId: string, disabled: boolean, actorUserId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await isOwner(actorUserId))) return { ok: false, error: "forbidden" };
  if (!(await isStaff(userId))) return { ok: false, error: "not_staff" };
  await pool.query("update users set disabled_at = $2 where id = $1", [userId, disabled ? new Date() : null]);
  if (disabled) await revokeAllSessionsForUser(userId);
  await audit({ actorUserId, action: disabled ? "staff.disable" : "staff.enable", entity: "user", entityId: userId });
  return { ok: true };
}

export async function listStaff() {
  const r = await pool.query(
    `select u.id, u.full_name, u.phone, u.disabled_at, u.created_at,
            coalesce(array_agg(p.permission order by p.permission) filter (where p.permission is not null), '{}') as permissions
       from users u left join staff_permissions p on p.user_id = u.id
      where u.kind = 'staff' group by u.id order by u.created_at`,
  );
  return r.rows.map((x) => ({
    id: x.id as string,
    fullName: x.full_name as string,
    phone: x.phone as string,
    disabled: !!x.disabled_at,
    permissions: x.permissions as string[],
  }));
}
