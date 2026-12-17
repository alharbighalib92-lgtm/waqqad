import { describe, it, expect } from "vitest";
import { pool } from "@/db/client";

describe("database", () => {
  it("connects to the test database", async () => {
    const r = await pool.query("select 1 as one, current_database() as db");
    expect(r.rows[0]).toEqual({ one: 1, db: "fasily_test" });
  });
});
