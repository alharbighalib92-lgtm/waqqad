import { describe, it, expect, beforeEach } from "vitest";
import { pool } from "@/db/client";
import { createOwner, createStaff, setStaffPermissions, setStaffDisabled } from "@/server/staff";
import { getApplicationDetail, listApplications, overviewCounts } from "@/server/admin";
import { applyPartner } from "@/server/partners";
import { resetDb, otpFor, future, PDF } from "../helpers";
import { PERMISSIONS } from "@/server/access-core";

describe("owner and staff", () => {
  beforeEach(resetDb);

  it("creates the owner once only", async () => {
    expect((await createOwner({ fullName: "مالك فصلي", phone: "0500000001", password: "Owner2026x" })).ok).toBe(true);
    expect(await createOwner({ fullName: "آخر", phone: "0500000009", password: "Owner2026x" })).toEqual({ ok: false, error: "owner_exists" });
  });

  it("lets the owner create staff with no permissions, then grant some", async () => {
    const o = await createOwner({ fullName: "مالك فصلي", phone: "0500000001", password: "Owner2026x" });
    if (!o.ok) throw new Error();
    const s = await createStaff({ fullName: "موظف التحقق", phone: "0500000002", password: "Staff2026x" }, o.userId);
    if (!s.ok) throw new Error(JSON.stringify(s));
    expect((await pool.query("select count(*)::int n from staff_permissions")).rows[0].n).toBe(0);
    expect(await setStaffPermissions(s.userId, ["verification.review", "audit.view"], o.userId)).toEqual({ ok: true });
    const p = await pool.query("select permission from staff_permissions where user_id = $1 order by permission", [s.userId]);
    expect(p.rows.map((x) => x.permission)).toEqual(["audit.view", "verification.review"]);
    const a = await pool.query("select action from audit_logs where action like 'staff.%' order by id");
    expect(a.rows.map((x) => x.action)).toEqual(["staff.create", "staff.permissions"]);
  });

  it("refuses staff management by staff without staff.manage", async () => {
    const o = await createOwner({ fullName: "مالك فصلي", phone: "0500000001", password: "Owner2026x" });
    if (!o.ok) throw new Error();
    const s = await createStaff({ fullName: "موظف", phone: "0500000002", password: "Staff2026x" }, o.userId);
    if (!s.ok) throw new Error();
    expect(await createStaff({ fullName: "موظف ثان", phone: "0500000003", password: "Staff2026x" }, s.userId)).toEqual({ ok: false, error: "forbidden" });
    expect(await setStaffPermissions(s.userId, ["staff.manage"], s.userId)).toEqual({ ok: false, error: "forbidden" });
  });

  it("keeps staff management with the owner alone, even for staff holding every permission", async () => {
    const o = await createOwner({ fullName: "مالك فصلي", phone: "0500000001", password: "Owner2026x" });
    if (!o.ok) throw new Error();
    const s = await createStaff({ fullName: "موظف", phone: "0500000002", password: "Staff2026x" }, o.userId);
    const t = await createStaff({ fullName: "موظف ثان", phone: "0500000003", password: "Staff2026x" }, o.userId);
    if (!s.ok || !t.ok) throw new Error();
    expect(await setStaffPermissions(s.userId, [...PERMISSIONS], o.userId)).toEqual({ ok: true });
    expect(await createStaff({ fullName: "ثالث", phone: "0500000004", password: "Staff2026x" }, s.userId)).toEqual({ ok: false, error: "forbidden" });
    expect(await setStaffPermissions(t.userId, ["audit.view"], s.userId)).toEqual({ ok: false, error: "forbidden" });
    expect(await setStaffDisabled(t.userId, true, s.userId)).toEqual({ ok: false, error: "forbidden" });
    expect(PERMISSIONS as readonly string[]).not.toContain("staff.manage");
  });

  it("never changes the owner through staff functions", async () => {
    const o = await createOwner({ fullName: "مالك فصلي", phone: "0500000001", password: "Owner2026x" });
    if (!o.ok) throw new Error();
    expect(await setStaffPermissions(o.userId, [], o.userId)).toEqual({ ok: false, error: "not_staff" });
    expect(await setStaffDisabled(o.userId, true, o.userId)).toEqual({ ok: false, error: "not_staff" });
  });

  it("masks the IBAN unless the viewer may see it in full", async () => {
    const o = await createOwner({ fullName: "مالك فصلي", phone: "0500000001", password: "Owner2026x" });
    if (!o.ok) throw new Error();
    const s = await createStaff({ fullName: "موظف", phone: "0500000002", password: "Staff2026x" }, o.userId);
    if (!s.ok) throw new Error();
    await setStaffPermissions(s.userId, ["verification.review"], o.userId);
    const p = await applyPartner(
      { ownerName: "سعد", phone: "0551112222", otp: await otpFor("+966551112222", "register"), email: "s@example.com", password: "Store2026x",
        tradeName: "متجر", crNumber: "1010123456", crExpiry: future(), nationalAddress: "RRRD2929", city: "الرياض",
        iban: "SA0380000000608010167519", bankName: "بنك", storeDescription: "تفصيل ثياب رجالية", termsAccepted: true },
      { cr: PDF(), ibanCert: PDF() },
    );
    if (!p.ok) throw new Error();
    const asStaff = await getApplicationDetail("partner", p.id, s.userId);
    expect(asStaff?.iban).not.toContain("0380000000608010");
    expect(asStaff?.iban.endsWith("7519")).toBe(true);
    const asOwner = await getApplicationDetail("partner", p.id, o.userId);
    expect(asOwner?.iban).toBe("SA0380000000608010167519");
    expect((await listApplications({ kind: "partner" }, s.userId)).length).toBe(1);
    expect((await overviewCounts()).partners.pending).toBe(1);
  });

  it("returns nothing to a viewer without verification.review", async () => {
    const o = await createOwner({ fullName: "مالك فصلي", phone: "0500000001", password: "Owner2026x" });
    if (!o.ok) throw new Error();
    const s = await createStaff({ fullName: "موظف", phone: "0500000002", password: "Staff2026x" }, o.userId);
    if (!s.ok) throw new Error();
    expect(await listApplications({ kind: "partner" }, s.userId)).toEqual([]);
  });
});
