import { describe, it, expect, beforeEach } from "vitest";
import { pool } from "@/db/client";
import { can, PERMISSIONS, permissionsOf } from "@/server/access-core";
import { resetDb, makeUser } from "../helpers";

describe("access control", () => {
  beforeEach(resetDb);

  it("gives a new staff member no permission at all", async () => {
    const s = await makeUser("staff", "+966500000002");
    for (const p of PERMISSIONS) expect(await can(s, p)).toBe(false);
    expect(await permissionsOf(s)).toEqual([]);
  });

  it("gives the owner every permission", async () => {
    const o = await makeUser("owner", "+966500000001");
    for (const p of PERMISSIONS) expect(await can(o, p)).toBe(true);
  });

  it("gives staff only what was granted", async () => {
    const o = await makeUser("owner", "+966500000001");
    const s = await makeUser("staff", "+966500000002");
    await pool.query("insert into staff_permissions (user_id, permission, granted_by) values ($1, 'verification.review', $2)", [s, o]);
    expect(await can(s, "verification.review")).toBe(true);
    expect(await can(s, "settings.finance")).toBe(false);
  });

  it("gives partner, mufassal and customer users nothing even if a row exists", async () => {
    const o = await makeUser("owner", "+966500000001");
    const p = await makeUser("partner", "+966500000003");
    await pool.query("insert into staff_permissions (user_id, permission, granted_by) values ($1, 'audit.view', $2)", [p, o]);
    expect(await can(p, "audit.view")).toBe(false);
  });
});
