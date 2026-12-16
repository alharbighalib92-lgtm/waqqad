import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db } from "./client";
import { seedSettings } from "./seed-settings";

export async function runMigrations() {
  await migrate(db, { migrationsFolder: path.resolve(process.cwd(), "drizzle") });
  await seedSettings();
}
