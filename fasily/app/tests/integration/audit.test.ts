import { describe, it, expect, beforeEach } from "vitest";
import { pool } from "@/db/client";
import { audit } from "@/server/audit";
import { resetDb, makeUser } from "../helpers";

describe("audit log", () => {
  beforeEach(resetDb);

  it("records an entry", async () => {
    const owner = await makeUser("owner", "+966500000001");
    await audit({ actorUserId: owner, action: "test.action", entity: "thing", entityId: "x1", meta: { a: 1 } });
    const r = await pool.query("select actor_user_id, action, entity, entity_id, meta from audit_logs");
    expect(r.rows).toEqual([{ actor_user_id: owner, action: "test.action", entity: "thing", entity_id: "x1", meta: { a: 1 } }]);
  });

  it("refuses UPDATE", async () => {
    await audit({ actorUserId: null, action: "a", entity: "e" });
    await expect(pool.query("update audit_logs set action='b'")).rejects.toThrow(/append-only/);
  });

  it("refuses DELETE", async () => {
    await audit({ actorUserId: null, action: "a", entity: "e" });
    await expect(pool.query("delete from audit_logs")).rejects.toThrow(/append-only/);
  });
});
