import { pool } from "@/db/client";
import { normalisePhone } from "./phone";
import { verifyOtp } from "./otp";
import { hashPassword, isStrongPassword } from "./password";
import { isNotExpired, isValidCr, isValidIban, normaliseDigits, normaliseIban } from "./validation";
import { checkUpload, saveDocument, type UploadedFile } from "./files";
import { audit } from "./audit";
import { withTx } from "./tx";

export type PartnerApplication = {
  ownerName: string;
  phone: string;
  otp: string;
  email: string;
  password: string;
  tradeName: string;
  crNumber: string;
  crExpiry: string;
  unifiedNumber?: string;
  nationalAddress: string;
  city: string;
  iban: string;
  bankName: string;
  storeDescription: string;
  termsAccepted: boolean;
};
export type PartnerFiles = { cr?: UploadedFile; ibanCert?: UploadedFile; ownership?: UploadedFile };
export type ApplyResult = { ok: true; id: string; userId: string } | { ok: false; errors: Record<string, string> };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** True if this IBAN is already on any store or Mufassal account (flag for review, spec §6.3). */
export async function ibanInUse(iban: string): Promise<boolean> {
  const r = await pool.query("select 1 from partners where iban = $1 union all select 1 from mufassals where iban = $1 limit 1", [iban]);
  return (r.rowCount ?? 0) > 0;
}

export async function applyPartner(a: PartnerApplication, files: PartnerFiles): Promise<ApplyResult> {
  const e: Record<string, string> = {};
  const phone = normalisePhone(a.phone);
  const iban = normaliseIban(a.iban);
  const cr = normaliseDigits(a.crNumber);
  const t = (s?: string) => (s ?? "").trim();

  if (t(a.ownerName).length < 2) e.ownerName = "اكتب اسم صاحب المنشأة.";
  if (!phone) e.phone = "رقم الجوال غير صحيح.";
  if (!EMAIL.test(t(a.email))) e.email = "البريد الإلكتروني غير صحيح.";
  if (!isStrongPassword(a.password)) e.password = "كلمة المرور 8 أحرف على الأقل وفيها حرف ورقم.";
  if (t(a.tradeName).length < 2) e.tradeName = "اكتب الاسم التجاري.";
  if (!isValidCr(cr)) e.crNumber = "رقم السجل التجاري 10 أرقام.";
  if (!isNotExpired(a.crExpiry)) e.crExpiry = "السجل التجاري منتهي أو التاريخ غير صحيح.";
  if (a.unifiedNumber && !/^7\d{9}$/.test(normaliseDigits(a.unifiedNumber))) e.unifiedNumber = "الرقم الموحد 10 أرقام ويبدأ بـ 7.";
  if (!/^[A-Za-z]{4}\d{4}$/.test(t(a.nationalAddress).replace(/\s/g, ""))) e.nationalAddress = "العنوان المختصر: 4 أحرف ثم 4 أرقام، مثل RRRD2929.";
  if (t(a.city).length < 2) e.city = "اختر المدينة.";
  if (!isValidIban(iban)) e.iban = "رقم الآيبان غير صحيح. يبدأ بـ SA ويتكوّن من 24 خانة.";
  if (t(a.bankName).length < 2) e.bankName = "اكتب اسم البنك.";
  if (t(a.storeDescription).length < 10) e.storeDescription = "صف متجرك في سطر على الأقل.";
  if (!a.termsAccepted) e.termsAccepted = "يجب الموافقة على الشروط والأحكام.";
  const crErr = checkUpload(files.cr);
  if (crErr) e.cr = crErr;
  const ibErr = checkUpload(files.ibanCert);
  if (ibErr) e.ibanCert = ibErr;
  if (files.ownership) {
    const oErr = checkUpload(files.ownership);
    if (oErr) e.ownership = oErr;
  }
  if (Object.keys(e).length) return { ok: false, errors: e };

  if ((await pool.query("select 1 from partners where cr_number = $1", [cr])).rowCount)
    return { ok: false, errors: { crNumber: "هذا السجل التجاري مسجّل في فَصْلِي." } };
  if ((await pool.query("select 1 from users where kind = 'partner' and phone = $1", [phone])).rowCount)
    return { ok: false, errors: { phone: "هذا الجوال مسجّل لمتجر آخر. سجّل الدخول." } };
  if (!(await verifyOtp(phone!, "register", a.otp))) return { ok: false, errors: { otp: "رمز التحقق غير صحيح أو انتهت صلاحيته." } };

  const flagged = await ibanInUse(iban);
  const passwordHash = await hashPassword(a.password);
  try {
    return await withTx(async (c) => {
      const u = await c.query(
        "insert into users (kind, full_name, phone, email, password_hash) values ('partner', $1, $2, $3, $4) returning id",
        [t(a.ownerName), phone, t(a.email), passwordHash],
      );
      const userId = u.rows[0].id as string;
      const p = await c.query(
        `insert into partners (owner_user_id, trade_name, owner_name, cr_number, cr_expiry, unified_number, national_address, city,
                               iban, bank_name, store_description, iban_flagged, terms_accepted_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, now()) returning id`,
        [
          userId,
          t(a.tradeName),
          t(a.ownerName),
          cr,
          a.crExpiry,
          a.unifiedNumber ? normaliseDigits(a.unifiedNumber) : null,
          t(a.nationalAddress).replace(/\s/g, "").toUpperCase(),
          t(a.city),
          iban,
          t(a.bankName),
          t(a.storeDescription),
          flagged,
        ],
      );
      const id = p.rows[0].id as string;
      const doc = (docType: string, file: UploadedFile, expiresOn?: string) =>
        saveDocument({ ownerKind: "partner", ownerId: id, ownerUserId: userId, docType, file, expiresOn, uploadedBy: userId }, c);
      await doc("cr", files.cr!, a.crExpiry);
      await doc("iban_certificate", files.ibanCert!);
      if (files.ownership) await doc("ownership", files.ownership);
      await c.query("insert into status_history (account_kind, account_id, from_status, to_status, actor_user_id) values ('partner', $1, null, 'pending', $2)", [id, userId]);
      await audit({ actorUserId: userId, action: "partner.apply", entity: "partner", entityId: id, meta: { ibanFlagged: flagged } }, c);
      return { ok: true as const, id, userId };
    });
  } catch (err) {
    if ((err as { code?: string }).code === "23505") return { ok: false, errors: { crNumber: "هذا السجل التجاري أو الجوال مسجّل مسبقاً." } };
    throw err;
  }
}

export type PublicStore = {
  id: string;
  tradeName: string;
  city: string;
  description: string;
  bannerUrl: string | null;
  logoUrl: string | null;
  offer: { title: string; percent: number } | null;
};

/** The only query that exposes stores to customers and visitors: approved stores only (D4). */
export async function listPublicStores(): Promise<PublicStore[]> {
  const r = await pool.query(
    `select p.id, p.trade_name, p.city, p.store_description,
       (select id from store_media m where m.partner_id = p.id and m.kind = 'banner' limit 1) as banner_id,
       (select id from store_media m where m.partner_id = p.id and m.kind = 'logo' limit 1) as logo_id,
       o.title as offer_title, o.percent as offer_percent
     from partners p
     left join store_offers o on o.partner_id = p.id
       and o.starts_on <= (now() at time zone 'Asia/Riyadh')::date and o.ends_on >= (now() at time zone 'Asia/Riyadh')::date
     where p.status = 'approved' order by p.trade_name`,
  );
  const url = (id: string | null) => (id ? `/api/v1/media/store/${id}` : null);
  return r.rows.map((x) => ({
    id: x.id,
    tradeName: x.trade_name,
    city: x.city,
    description: x.store_description,
    bannerUrl: url(x.banner_id),
    logoUrl: url(x.logo_id),
    offer: x.offer_title ? { title: x.offer_title, percent: x.offer_percent } : null,
  }));
}

export async function getPartnerForUser(userId: string) {
  const r = await pool.query(
    "select id, trade_name, status, status_reason, iban, created_at from partners where owner_user_id = $1",
    [userId],
  );
  return r.rows[0] ?? null;
}
