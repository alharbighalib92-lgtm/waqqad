export default async function setup() {
  process.env.APP_ENV = "test";
  process.env.DATABASE_URL = "postgres://fasily@localhost:5433/fasily_test";
  process.env.SESSION_SECRET = "test-secret";
  const { Pool } = await import("pg");
  const p = new Pool({ connectionString: process.env.DATABASE_URL });
  await p.query("drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;");
  await p.end();
  const { runMigrations } = await import("../src/db/migrate");
  await runMigrations();
  const { pool } = await import("../src/db/client");
  await pool.end();
}
