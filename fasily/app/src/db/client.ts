import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { config } from "@/server/config";
import * as schema from "./schema";

const g = globalThis as unknown as { __fasilyPool?: Pool };
export const pool = g.__fasilyPool ?? new Pool({ connectionString: config().databaseUrl, max: 10 });
if (config().appEnv !== "production") g.__fasilyPool = pool;

export const db = drizzle(pool, { schema });
export type Db = typeof db;
