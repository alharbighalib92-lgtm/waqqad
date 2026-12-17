import { describe, it, expect, beforeEach } from "vitest";
import { pool } from "@/db/client";
import { applyMufassal, type MufassalApplication } from "@/server/mufassals";
import { resetDb, otpFor, future, past, PDF, PNG } from "../helpers";

async function app(over: Partial<MufassalApplication> = {}): Promise<MufassalApplication> {
  const phone = over.phone ?? "0561112222";
  return {
    fullName: "فهد العتيبي",
    nationalId: "1000000008",
    phone,
    otp: await otpFor("+966" + phone.slice(1), "register"),
    email: "fahad@example.com",
    password: "Mufassal1x",
    freelanceDocNumber: "FL-123456",
    freelanceDocExpiry: future(),
    region: "منطقة الرياض",
    city: "الرياض",
    address: "حي النخيل، شارع الأمير محمد",
    iban: "SA0380000000608010167519",
    bankName: "مصرف الراجحي",
    termsAccepted: true,
    ...over,
  };
}
const files = () => ({ idDoc: PDF("id.pdf"), freelanceDoc: PDF("fl.pdf"), ibanCert: PDF("iban.pdf"), photo: PNG("me.png") });

describe("Mufassal application", () => {
  beforeEach(resetDb);

  it("creates a pending Mufassal with documents", async () => {
    const r = await applyMufassal(await app(), files());
    expect(r.ok).toBe(true);
    const m = await pool.query("select status, national_id from mufassals");
    expect(m.rows).toEqual([{ status: "pending", national_id: "1000000008" }]);
    const d = await pool.query("select doc_type from documents order by doc_type");
    expect(d.rows.map((x) => x.doc_type)).toEqual(["freelance", "iban_certificate", "national_id", "photo"]);
  });

  it("refuses a national ID already registered", async () => {
    await applyMufassal(await app(), files());
    const r = await applyMufassal(await app({ phone: "0563334444" }), files());
    expect(r).toMatchObject({ ok: false, errors: { nationalId: expect.any(String) } });
  });

  it("refuses an invalid national ID", async () => {
    const r = await applyMufassal(await app({ nationalId: "1000000007" }), files());
    expect(r).toMatchObject({ ok: false, errors: { nationalId: expect.any(String) } });
  });

  it("refuses an expired freelance document", async () => {
    const r = await applyMufassal(await app({ freelanceDocExpiry: past() }), files());
    expect(r).toMatchObject({ ok: false, errors: { freelanceDocExpiry: expect.any(String) } });
  });

  it("refuses without accepting the terms", async () => {
    const r = await applyMufassal(await app({ termsAccepted: false }), files());
    expect(r).toMatchObject({ ok: false, errors: { termsAccepted: expect.any(String) } });
  });

  it("refuses when the freelance document is missing", async () => {
    const f = files() as Partial<ReturnType<typeof files>>;
    delete f.freelanceDoc;
    const r = await applyMufassal(await app(), f);
    expect(r).toMatchObject({ ok: false, errors: { freelanceDoc: expect.any(String) } });
  });
});
