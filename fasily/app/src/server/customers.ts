import { pool } from "@/db/client";
import { normalisePhone } from "./phone";
import { verifyOtp } from "./otp";
import { audit } from "./audit";
import { withTx } from "./tx";

export type RegisterCustomerResult =
  | { ok: true; userId: string; customerNo: string }
  | { ok: false; reason: "invalid" | "otp_invalid" | "phone_taken" };

export async function customerExists(phone: string): Promise<boolean> {
  const r = await pool.query("select 1 from users where kind = 'customer' and phone = $1", [phone]);
  return (r.rowCount ?? 0) > 0;
}

/** Creates a customer only after the phone is proven by OTP (spec §4.1). */
export async function registerCustomer(input: {
  fullName: string;
  phone: string;
  email?: string;
  otp: string;
}): Promise<RegisterCustomerResult> {
  const phone = normalisePhone(input.phone);
  const fullName = (input.fullName ?? "").trim().replace(/\s+/g, " ");
  const email = input.email?.trim() || null;
  if (!phone || fullName.length < 2 || fullName.length > 80) return { ok: false, reason: "invalid" };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, reason: "invalid" };
  if (await customerExists(phone)) return { ok: false, reason: "phone_taken" };
  if (!(await verifyOtp(phone, "register", input.otp))) return { ok: false, reason: "otp_invalid" };

  try {
    return await withTx(async (c) => {
      const u = await c.query(
        "insert into users (kind, full_name, phone, email) values ('customer', $1, $2, $3) returning id",
        [fullName, phone, email],
      );
      const userId = u.rows[0].id as string;
      const seq = await c.query("select nextval('customer_no_seq') as n");
      const customerNo = `FC-${String(seq.rows[0].n).padStart(6, "0")}`;
      await c.query("insert into customers (user_id, customer_no) values ($1, $2)", [userId, customerNo]);
      await audit({ actorUserId: userId, action: "customer.register", entity: "customer", entityId: userId }, c);
      return { ok: true as const, userId, customerNo };
    });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return { ok: false, reason: "phone_taken" };
    throw e;
  }
}

export async function loginCustomer(input: {
  phone: string;
  otp: string;
}): Promise<{ ok: true; userId: string } | { ok: false; reason: "invalid" | "otp_invalid" | "no_account" }> {
  const phone = normalisePhone(input.phone);
  if (!phone) return { ok: false, reason: "invalid" };
  const r = await pool.query("select id from users where kind = 'customer' and phone = $1 and disabled_at is null", [phone]);
  if (!r.rows[0]) return { ok: false, reason: "no_account" };
  if (!(await verifyOtp(phone, "login", input.otp))) return { ok: false, reason: "otp_invalid" };
  return { ok: true, userId: r.rows[0].id };
}

export async function getCustomerProfile(userId: string) {
  const r = await pool.query(
    `select u.full_name, u.phone, u.email, u.created_at, c.customer_no
       from users u join customers c on c.user_id = u.id where u.id = $1`,
    [userId],
  );
  const x = r.rows[0];
  return x
    ? { fullName: x.full_name as string, phone: x.phone as string, email: x.email as string | null, customerNo: x.customer_no as string, createdAt: x.created_at as Date }
    : null;
}
