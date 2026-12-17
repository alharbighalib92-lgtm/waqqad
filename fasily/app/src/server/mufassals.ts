import { pool } from "@/db/client";
import { normalisePhone } from "./phone";
import { verifyOtp } from "./otp";
import { hashPassword, isStrongPassword } from "./password";
import { isNotExpired, isValidIban, isValidNationalId, normaliseDigits, normaliseIban } from "./validation";
import { checkUpload, saveDocument, type UploadedFile } from "./files";
import { ibanInUse, type ApplyResult } from "./partners";
import { audit } from "./audit";
import { withTx } from "./tx";

export type MufassalApplication = {
  fullName: string;
  nationalId: string;
  phone: string;
  otp: string;
  email: string;
  password: string;
  freelanceDocNumber: string;
  freelanceDocExpiry: string;
  region: string;
  city: string;
  address: string;
  iban: string;
  bankName: string;
  termsAccepted: boolean;
};
export type MufassalFiles = { idDoc?: UploadedFile; freelanceDoc?: UploadedFile; ibanCert?: UploadedFile; photo?: UploadedFile };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Spec §4.3: a Mufassal applies with ID, a valid freelance document and a bank account; starts pending (D5). */
export async function applyMufassal(a: MufassalApplication, files: MufassalFiles): Promise<ApplyResult> {
  const e: Record<string, string> = {};
  const t = (s?: string) => (s ?? "").trim();
  const phone = normalisePhone(a.phone);
  const nid = normaliseDigits(a.nationalId);
  const iban = normaliseIban(a.iban);

  if (t(a.fullName).split(/\s+/).length < 2) e.fullName = "اكتب اسمك الكامل كما في الهوية.";
  if (!isValidNationalId(nid)) e.nationalId = "رقم الهوية أو الإقامة غير صحيح.";
  if (!phone) e.phone = "رقم الجوال غير صحيح.";
  if (!EMAIL.test(t(a.email))) e.email = "البريد الإلكتروني غير صحيح.";
  if (!isStrongPassword(a.password)) e.password = "كلمة المرور 8 أحرف على الأقل وفيها حرف ورقم.";
  if (t(a.freelanceDocNumber).length < 4) e.freelanceDocNumber = "اكتب رقم وثيقة العمل الحر.";
  if (!isNotExpired(a.freelanceDocExpiry)) e.freelanceDocExpiry = "وثيقة العمل الحر منتهية أو التاريخ غير صحيح.";
  if (t(a.region).length < 2) e.region = "اختر المنطقة.";
  if (t(a.city).length < 2) e.city = "اختر المدينة.";
  if (t(a.address).length < 5) e.address = "اكتب العنوان.";
  if (!isValidIban(iban)) e.iban = "رقم الآيبان غير صحيح. يبدأ بـ SA ويتكوّن من 24 خانة.";
  if (t(a.bankName).length < 2) e.bankName = "اختر البنك.";
  if (!a.termsAccepted) e.termsAccepted = "يجب الموافقة على الشروط والأحكام.";
  for (const [k, f] of [["idDoc", files.idDoc], ["freelanceDoc", files.freelanceDoc], ["ibanCert", files.ibanCert]] as const) {
    const err = checkUpload(f);
    if (err) e[k] = err;
  }
  if (files.photo) {
    const err = checkUpload(files.photo);
    if (err) e.photo = err;
  }
  if (Object.keys(e).length) return { ok: false, errors: e };

  if ((await pool.query("select 1 from mufassals where national_id = $1", [nid])).rowCount)
    return { ok: false, errors: { nationalId: "رقم الهوية هذا مسجّل لمفصّل في فَصْلِي." } };
  if ((await pool.query("select 1 from users where kind = 'mufassal' and phone = $1", [phone])).rowCount)
    return { ok: false, errors: { phone: "هذا الجوال مسجّل لمفصّل آخر. سجّل الدخول." } };
  if (!(await verifyOtp(phone!, "register", a.otp))) return { ok: false, errors: { otp: "رمز التحقق غير صحيح أو انتهت صلاحيته." } };

  const flagged = await ibanInUse(iban);
  const passwordHash = await hashPassword(a.password);
  try {
    return await withTx(async (c) => {
      const u = await c.query(
        "insert into users (kind, full_name, phone, email, password_hash) values ('mufassal', $1, $2, $3, $4) returning id",
        [t(a.fullName), phone, t(a.email), passwordHash],
      );
      const userId = u.rows[0].id as string;
      const m = await c.query(
        `insert into mufassals (user_id, national_id, freelance_doc_number, freelance_doc_expiry, region, city, address, iban, bank_name, iban_flagged, terms_accepted_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, now()) returning id`,
        [userId, nid, t(a.freelanceDocNumber), a.freelanceDocExpiry, t(a.region), t(a.city), t(a.address), iban, t(a.bankName), flagged],
      );
      const id = m.rows[0].id as string;
      const doc = (docType: string, file: UploadedFile, expiresOn?: string) =>
        saveDocument({ ownerKind: "mufassal", ownerId: id, ownerUserId: userId, docType, file, expiresOn, uploadedBy: userId }, c);
      await doc("national_id", files.idDoc!);
      await doc("freelance", files.freelanceDoc!, a.freelanceDocExpiry);
      await doc("iban_certificate", files.ibanCert!);
      if (files.photo) await doc("photo", files.photo);
      await c.query(
        "insert into status_history (account_kind, account_id, from_status, to_status, actor_user_id) values ('mufassal', $1, null, 'pending', $2)",
        [id, userId],
      );
      await audit({ actorUserId: userId, action: "mufassal.apply", entity: "mufassal", entityId: id, meta: { ibanFlagged: flagged } }, c);
      return { ok: true as const, id, userId };
    });
  } catch (err) {
    if ((err as { code?: string }).code === "23505") return { ok: false, errors: { nationalId: "رقم الهوية أو الجوال مسجّل مسبقاً." } };
    throw err;
  }
}
