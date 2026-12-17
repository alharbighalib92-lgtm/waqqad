import { pool } from "@/db/client";
import { seedSettings } from "@/db/seed-settings";

/** Empties every table and re-seeds settings. Test-only. */
export async function resetDb() {
  const r = await pool.query(
    "select tablename from pg_tables where schemaname='public' and tablename not like '__drizzle%'",
  );
  const names = r.rows.map((x) => `"${x.tablename}"`).join(", ");
  if (names) await pool.query(`truncate ${names} restart identity cascade`);
  // Standalone sequences are not owned by a table, so TRUNCATE ... RESTART IDENTITY leaves them running.
  await pool.query("alter sequence customer_no_seq restart with 1");
  await seedSettings();
}

export async function makeUser(kind: "customer" | "partner" | "mufassal" | "staff" | "owner", phone: string) {
  const r = await pool.query(
    "insert into users (kind, full_name, phone) values ($1, $2, $3) returning id",
    [kind, `Test ${kind}`, phone],
  );
  return r.rows[0].id as string;
}

export const PDF = (name = "doc.pdf") => ({ name, type: "application/pdf", bytes: Buffer.from("%PDF-1.4\n% test document\n") });
export const PNG = (name = "img.png") => ({ name, type: "image/png", bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]) });
export const EXE = (name = "fake.pdf") => ({ name, type: "application/pdf", bytes: Buffer.from("MZ\x90\x00this is not a pdf") });

export async function otpFor(phone: string, purpose: "register" | "login") {
  const { issueOtp } = await import("@/server/otp");
  const { latestDevCode } = await import("@/server/sms");
  await issueOtp(phone, purpose);
  return (await latestDevCode(phone))!;
}

export function future(days = 365) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}
export function past(days = 1) {
  return new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
}
