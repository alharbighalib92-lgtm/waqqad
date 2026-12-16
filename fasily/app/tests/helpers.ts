import { pool } from "@/db/client";
import { seedSettings } from "@/db/seed-settings";

/** Empties every table and re-seeds settings. Test-only. */
export async function resetDb() {
  const r = await pool.query(
    "select tablename from pg_tables where schemaname='public' and tablename not like '__drizzle%'",
  );
  const names = r.rows.map((x) => `"${x.tablename}"`).join(", ");
  if (names) await pool.query(`truncate ${names} restart identity cascade`);
  await seedSettings();
}

export async function makeUser(kind: "customer" | "partner" | "mufassal" | "staff" | "owner", phone: string) {
  const r = await pool.query(
    "insert into users (kind, full_name, phone) values ($1, $2, $3) returning id",
    [kind, `Test ${kind}`, phone],
  );
  return r.rows[0].id as string;
}
