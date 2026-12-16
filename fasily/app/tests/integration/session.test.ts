import { describe, it, expect, beforeEach } from "vitest";
import { issueSessionToken, lookupSession, revokeSessionToken } from "@/server/session-core";
import { hashPassword, verifyPassword } from "@/server/password";
import { resetDb, makeUser } from "../helpers";

describe("sessions", () => {
  beforeEach(resetDb);

  it("returns the user for the portal it was issued for", async () => {
    const u = await makeUser("partner", "+966501111111");
    const t = await issueSessionToken(u, "partner");
    expect((await lookupSession(t, "partner"))?.user.id).toBe(u);
  });

  it("does not return a partner session for the owner portal", async () => {
    const u = await makeUser("partner", "+966501111111");
    const t = await issueSessionToken(u, "partner");
    expect(await lookupSession(t, "owner")).toBeNull();
  });

  it("returns nothing after revoke", async () => {
    const u = await makeUser("customer", "+966501111111");
    const t = await issueSessionToken(u, "customer");
    await revokeSessionToken(t);
    expect(await lookupSession(t, "customer")).toBeNull();
  });

  it("returns nothing for a disabled user", async () => {
    const u = await makeUser("customer", "+966501111111");
    const t = await issueSessionToken(u, "customer");
    const { pool } = await import("@/db/client");
    await pool.query("update users set disabled_at = now() where id = $1", [u]);
    expect(await lookupSession(t, "customer")).toBeNull();
  });

  it("refuses to issue a session for the wrong portal kind", async () => {
    const u = await makeUser("partner", "+966501111111");
    await expect(issueSessionToken(u, "owner")).rejects.toThrow();
  });
});

describe("passwords", () => {
  it("verifies the right password only", async () => {
    const h = await hashPassword("Secret#2026");
    expect(h).not.toContain("Secret");
    expect(await verifyPassword("Secret#2026", h)).toBe(true);
    expect(await verifyPassword("secret#2026", h)).toBe(false);
  });
});
