import { describe, it, expect, beforeEach } from "vitest";
import { pool } from "@/db/client";
import { checkUpload, readDocumentForUser, saveDocument } from "@/server/files";
import { resetDb, makeUser, PDF, EXE } from "../helpers";

async function docOf(userKind: "partner" | "mufassal", phone: string) {
  const u = await makeUser(userKind, phone);
  const id = await saveDocument({ ownerKind: userKind, ownerId: u, ownerUserId: u, docType: "cr", file: PDF(), uploadedBy: u });
  return { u, id };
}

describe("private documents", () => {
  beforeEach(resetDb);

  it("refuses a non-PDF disguised with a .pdf name", () => {
    expect(checkUpload(EXE())).toMatch(/PDF/);
  });

  it("refuses a file over 10 MB", () => {
    const big = { ...PDF(), bytes: Buffer.concat([Buffer.from("%PDF"), Buffer.alloc(10 * 1024 * 1024)]) };
    expect(checkUpload(big)).toMatch(/10/);
  });

  it("lets the document's own user read it without an audit entry", async () => {
    const { u, id } = await docOf("partner", "+966551110000");
    expect((await readDocumentForUser(id, u))?.mime).toBe("application/pdf");
    expect((await pool.query("select count(*)::int n from audit_logs where action='document.open'")).rows[0].n).toBe(0);
  });

  it("refuses another store", async () => {
    const { id } = await docOf("partner", "+966551110000");
    const other = await makeUser("partner", "+966551119999");
    expect(await readDocumentForUser(id, other)).toBeNull();
  });

  it("refuses staff without verification.review", async () => {
    const { id } = await docOf("mufassal", "+966561110000");
    const staff = await makeUser("staff", "+966500000002");
    expect(await readDocumentForUser(id, staff)).toBeNull();
  });

  it("lets staff with verification.review read it, and audits the read", async () => {
    const { id } = await docOf("mufassal", "+966561110000");
    const owner = await makeUser("owner", "+966500000001");
    const staff = await makeUser("staff", "+966500000002");
    await pool.query("insert into staff_permissions (user_id, permission, granted_by) values ($1,'verification.review',$2)", [staff, owner]);
    expect(await readDocumentForUser(id, staff)).not.toBeNull();
    const a = await pool.query("select actor_user_id, entity_id from audit_logs where action='document.open'");
    expect(a.rows).toEqual([{ actor_user_id: staff, entity_id: id }]);
  });

  it("returns null for a malformed id", async () => {
    const owner = await makeUser("owner", "+966500000001");
    expect(await readDocumentForUser("../../etc/passwd", owner)).toBeNull();
  });
});
