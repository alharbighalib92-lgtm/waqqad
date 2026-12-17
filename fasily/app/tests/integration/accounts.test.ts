import { describe, it, expect, beforeEach } from "vitest";
import { pool } from "@/db/client";
import { transition, expireDocuments, uploadRequestedDocument } from "@/server/accounts";
import { applyPartner, listPublicStores } from "@/server/partners";
import { applyMufassal } from "@/server/mufassals";
import { resetDb, makeUser, otpFor, future, past, PDF, PNG } from "../helpers";

async function partner() {
  const r = await applyPartner(
    {
      ownerName: "سعد التميمي", phone: "0551112222", otp: await otpFor("+966551112222", "register"), email: "s@example.com",
      password: "Store2026x", tradeName: "متجر الأصيل", crNumber: "1010123456", crExpiry: future(), nationalAddress: "RRRD2929",
      city: "الرياض", iban: "SA0380000000608010167519", bankName: "مصرف الراجحي", storeDescription: "تفصيل ثياب رجالية", termsAccepted: true,
    },
    { cr: PDF(), ibanCert: PDF() },
  );
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r;
}

async function reviewer() {
  const owner = await makeUser("owner", "+966500000001");
  return owner;
}

const status = async (id: string) => (await pool.query("select status, status_reason from partners where id = $1", [id])).rows[0];

describe("account status machine", () => {
  beforeEach(resetDb);

  it("refuses a transition the spec does not allow", async () => {
    const p = await partner();
    const o = await reviewer();
    expect(await transition({ kind: "partner", id: p.id, to: "approved", actorUserId: o })).toEqual({ ok: false, reason: "not_allowed" });
  });

  it("requires a reason to reject, suspend or request documents", async () => {
    const p = await partner();
    const o = await reviewer();
    await transition({ kind: "partner", id: p.id, to: "under_review", actorUserId: o });
    expect(await transition({ kind: "partner", id: p.id, to: "rejected", actorUserId: o })).toEqual({ ok: false, reason: "reason_required" });
    expect(await transition({ kind: "partner", id: p.id, to: "documents_required", actorUserId: o, reason: "  " })).toEqual({ ok: false, reason: "reason_required" });
  });

  it("refuses a staff member without the permission", async () => {
    const p = await partner();
    const s = await makeUser("staff", "+966500000002");
    expect(await transition({ kind: "partner", id: p.id, to: "under_review", actorUserId: s })).toEqual({ ok: false, reason: "forbidden" });
  });

  it("approves through review, records history and audit, and shows the store publicly", async () => {
    const p = await partner();
    const o = await reviewer();
    expect(await transition({ kind: "partner", id: p.id, to: "under_review", actorUserId: o })).toEqual({ ok: true });
    expect(await transition({ kind: "partner", id: p.id, to: "approved", actorUserId: o })).toEqual({ ok: true });
    expect((await listPublicStores()).length).toBe(1);
    const h = await pool.query("select from_status, to_status, actor_user_id from status_history where account_id = $1 order by id", [p.id]);
    expect(h.rows.map((x) => x.to_status)).toEqual(["pending", "under_review", "approved"]);
    expect(h.rows[2].actor_user_id).toBe(o);
    const a = await pool.query("select action from audit_logs where entity_id = $1 and action like 'account.%' order by id", [p.id]);
    expect(a.rows.map((x) => x.action)).toEqual(["account.under_review", "account.approved"]);
  });

  it("hides a suspended store and needs accounts.suspend to do it", async () => {
    const p = await partner();
    const o = await reviewer();
    await transition({ kind: "partner", id: p.id, to: "under_review", actorUserId: o });
    await transition({ kind: "partner", id: p.id, to: "approved", actorUserId: o });
    const s = await makeUser("staff", "+966500000002");
    await pool.query("insert into staff_permissions (user_id, permission, granted_by) values ($1,'verification.review',$2)", [s, o]);
    expect(await transition({ kind: "partner", id: p.id, to: "suspended", actorUserId: s, reason: "شكوى" })).toEqual({ ok: false, reason: "forbidden" });
    expect(await transition({ kind: "partner", id: p.id, to: "suspended", actorUserId: o, reason: "شكاوى متكررة" })).toEqual({ ok: true });
    expect(await listPublicStores()).toEqual([]);
    expect(await status(p.id)).toEqual({ status: "suspended", status_reason: "شكاوى متكررة" });
  });

  it("lets only one of two simultaneous decisions win", async () => {
    const p = await partner();
    const o = await reviewer();
    await transition({ kind: "partner", id: p.id, to: "under_review", actorUserId: o });
    const [a, b] = await Promise.all([
      transition({ kind: "partner", id: p.id, to: "approved", actorUserId: o }),
      transition({ kind: "partner", id: p.id, to: "rejected", actorUserId: o, reason: "سجل غير مطابق" }),
    ]);
    expect([a, b].filter((x) => x.ok)).toHaveLength(1);
    expect([a, b].filter((x) => !x.ok)[0]).toMatchObject({ ok: false });
    const h = await pool.query("select count(*)::int n from status_history where account_id = $1 and from_status = 'under_review'", [p.id]);
    expect(h.rows[0].n).toBe(1);
  });

  it("returns the account to review when the applicant uploads a requested document", async () => {
    const p = await partner();
    const o = await reviewer();
    await transition({ kind: "partner", id: p.id, to: "under_review", actorUserId: o });
    await transition({ kind: "partner", id: p.id, to: "documents_required", actorUserId: o, reason: "صورة السجل غير واضحة" });
    const newExpiry = future(700);
    const r = await uploadRequestedDocument({ kind: "partner", userId: p.userId, docType: "cr", file: PDF("cr2.pdf"), expiresOn: newExpiry });
    expect(r).toEqual({ ok: true });
    expect((await status(p.id)).status).toBe("under_review");
    const d = await pool.query("select original_name from documents where owner_id = $1 and doc_type = 'cr' and superseded_at is null", [p.id]);
    expect(d.rows).toEqual([{ original_name: "cr2.pdf" }]);
    const e = await pool.query("select to_char(cr_expiry,'YYYY-MM-DD') e from partners where id = $1", [p.id]);
    expect(e.rows[0].e).toBe(newExpiry);
  });

  it("refuses document changes from an approved account, so expiry dates cannot move without review", async () => {
    const p = await partner();
    const o = await reviewer();
    await transition({ kind: "partner", id: p.id, to: "under_review", actorUserId: o });
    await transition({ kind: "partner", id: p.id, to: "approved", actorUserId: o });
    const before = (await pool.query("select to_char(cr_expiry,'YYYY-MM-DD') e from partners where id = $1", [p.id])).rows[0].e;
    const r = await uploadRequestedDocument({ kind: "partner", userId: p.userId, docType: "cr", file: PDF("cr2.pdf"), expiresOn: future(3000) });
    expect(r).toMatchObject({ ok: false });
    expect((await pool.query("select to_char(cr_expiry,'YYYY-MM-DD') e from partners where id = $1", [p.id])).rows[0].e).toBe(before);
  });

  it("refuses an expired replacement document", async () => {
    const p = await partner();
    const r = await uploadRequestedDocument({ kind: "partner", userId: p.userId, docType: "cr", file: PDF(), expiresOn: past() });
    expect(r).toMatchObject({ ok: false });
  });

  it("moves an approved Mufassal whose freelance document expired to documents_required", async () => {
    const m = await applyMufassal(
      {
        fullName: "فهد العتيبي", nationalId: "1000000008", phone: "0561112222", otp: await otpFor("+966561112222", "register"),
        email: "f@example.com", password: "Mufassal1x", freelanceDocNumber: "FL-1234", freelanceDocExpiry: future(),
        region: "منطقة الرياض", city: "الرياض", address: "حي النخيل", iban: "SA0380000000608010167519", bankName: "بنك البلاد", termsAccepted: true,
      },
      { idDoc: PDF(), freelanceDoc: PDF(), ibanCert: PDF(), photo: PNG() },
    );
    if (!m.ok) throw new Error("setup");
    await pool.query("update mufassals set status = 'approved', freelance_doc_expiry = current_date - 1 where id = $1", [m.id]);
    const n = await expireDocuments(new Date());
    expect(n).toBe(1);
    const r = await pool.query("select status, status_reason from mufassals where id = $1", [m.id]);
    expect(r.rows[0]).toEqual({ status: "documents_required", status_reason: "انتهت صلاحية وثيقة العمل الحر" });
    expect(await expireDocuments(new Date())).toBe(0);
  });
});
