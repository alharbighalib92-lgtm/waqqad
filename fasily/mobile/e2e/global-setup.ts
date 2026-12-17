import { execFileSync } from "node:child_process";
import path from "node:path";
import { E2E_DB } from "./playwright.config";

export const OWNER = { fullName: "مالك فصلي", phone: "0500000101", password: "Owner2026pass" };
export const STAFF = { fullName: "موظف بلا صلاحيات", phone: "0500000102", password: "Staff2026pass" };

/** Fresh schema and the one owner, using the website's own e2e seed script. */
export default async function setup() {
  execFileSync("npx", ["tsx", "tests/e2e/seed.ts"], {
    cwd: path.resolve(__dirname, "../../app"),
    stdio: "inherit",
    env: { ...process.env, APP_ENV: "development", DATABASE_URL: E2E_DB, SESSION_SECRET: "e2e-secret", SEED_JSON: JSON.stringify({ OWNER, STAFF }) },
  });
}
