import { Pool } from "pg";

async function main() {
  const { OWNER, STAFF } = JSON.parse(process.env.SEED_JSON!);
  const p = new Pool({ connectionString: process.env.DATABASE_URL });
  await p.query("drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;");
  await p.end();
  const { runMigrations } = await import("../../src/db/migrate");
  await runMigrations();
  const { createOwner, createStaff } = await import("../../src/server/staff");
  const o = await createOwner(OWNER);
  if (!o.ok) throw new Error(o.error);
  const s = await createStaff(STAFF, o.userId);
  if (!s.ok) throw new Error(s.error);
  const { pool } = await import("../../src/db/client");
  await pool.end();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
