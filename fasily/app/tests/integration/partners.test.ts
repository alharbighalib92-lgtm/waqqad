import { describe, it, expect, beforeEach } from "vitest";
import { pool } from "@/db/client";
import { applyPartner, listPublicStores, type PartnerApplication } from "@/server/partners";
import { resetDb, otpFor, future, past, PDF } from "../helpers";

const IBAN = "SA0380000000608010167519";

async function app(over: Partial<PartnerApplication> = {}): Promise<PartnerApplication> {
  const phone = over.phone ?? "0551112222";
  return {
    ownerName: "سعد التميمي",
    phone,
    otp: await otpFor("+966" + phone.slice(1), "register"),
    email: "store@example.com",
    password: "Store2026x",
    tradeName: "متجر الأصيل للثياب",
    crNumber: "1010123456",
    crExpiry: future(),
    unifiedNumber: "",
    nationalAddress: "RRRD2929",
    city: "الرياض",
    iban: IBAN,
    bankName: "البنك الأهلي السعودي",
    storeDescription: "تفصيل ثياب رجالية",
    termsAccepted: true,
    ...over,
  };
}
const files = () => ({ cr: PDF("cr.pdf"), ibanCert: PDF("iban.pdf") });

describe("partner application", () => {
  beforeEach(resetDb);

  it("creates a pending store with its documents", async () => {
    const r = await applyPartner(await app(), files());
    expect(r.ok).toBe(true);
    const p = await pool.query("select status, iban_flagged, cr_number from partners");
    expect(p.rows).toEqual([{ status: "pending", iban_flagged: false, cr_number: "1010123456" }]);
    const d = await pool.query("select doc_type from documents order by doc_type");
    expect(d.rows.map((x) => x.doc_type)).toEqual(["cr", "iban_certificate"]);
    const h = await pool.query("select from_status, to_status from status_history");
    expect(h.rows).toEqual([{ from_status: null, to_status: "pending" }]);
  });

  it("refuses a CR number already registered", async () => {
    await applyPartner(await app(), files());
    const r = await applyPartner(await app({ phone: "0553334444" }), files());
    expect(r).toMatchObject({ ok: false, errors: { crNumber: expect.any(String) } });
  });

  it("refuses an expired CR", async () => {
    const r = await applyPartner(await app({ crExpiry: past() }), files());
    expect(r).toMatchObject({ ok: false, errors: { crExpiry: expect.any(String) } });
  });

  it("refuses an invalid IBAN", async () => {
    const r = await applyPartner(await app({ iban: "SA0380000000608010167518" }), files());
    expect(r).toMatchObject({ ok: false, errors: { iban: expect.any(String) } });
  });

  it("refuses without terms, without OTP, or with a weak password", async () => {
    expect(await applyPartner(await app({ termsAccepted: false }), files())).toMatchObject({ ok: false, errors: { termsAccepted: expect.any(String) } });
    expect(await applyPartner(await app({ password: "short" }), files())).toMatchObject({ ok: false, errors: { password: expect.any(String) } });
    expect(await applyPartner({ ...(await app()), otp: "000000x" }, files())).toMatchObject({ ok: false, errors: { otp: expect.any(String) } });
    expect((await pool.query("select count(*)::int n from partners")).rows[0].n).toBe(0);
  });

  it("refuses when a required document is missing", async () => {
    const r = await applyPartner(await app(), { cr: PDF() } as never);
    expect(r).toMatchObject({ ok: false, errors: { ibanCert: expect.any(String) } });
  });

  it("flags, but accepts, an IBAN used by another account", async () => {
    await applyPartner(await app(), files());
    const r = await applyPartner(await app({ phone: "0553334444", crNumber: "1010999999" }), files());
    expect(r.ok).toBe(true);
    const p = await pool.query("select cr_number, iban_flagged from partners order by created_at");
    expect(p.rows.map((x) => x.iban_flagged)).toEqual([false, true]);
  });

  it("never lists a store that is not approved", async () => {
    await applyPartner(await app(), files());
    for (const s of ["pending", "under_review", "documents_required", "rejected", "suspended"]) {
      await pool.query("update partners set status = $1", [s]);
      expect(await listPublicStores()).toEqual([]);
    }
    await pool.query("update partners set status = 'approved'");
    expect((await listPublicStores()).map((x) => x.tradeName)).toEqual(["متجر الأصيل للثياب"]);
  });
});
