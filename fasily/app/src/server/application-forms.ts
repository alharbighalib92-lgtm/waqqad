import { pool } from "@/db/client";
import { applyPartner, type ApplyResult } from "./partners";
import { applyMufassal } from "./mufassals";
import { fromFormFile } from "./files";
import { normalisePhone } from "./phone";
import { issueOtp } from "./otp";
import { latestDevCode } from "./sms";

const s = (f: FormData, k: string) => String(f.get(k) ?? "");

/** Sends the registration code to a store or Mufassal applicant (web form and app share this). */
export async function sendApplicantCode(kind: "partner" | "mufassal", phoneInput: string): Promise<{ ok: true; phone: string; devCode: string | null } | { ok: false; error: string; status: number }> {
  const phone = normalisePhone(phoneInput);
  if (!phone) return { ok: false, status: 400, error: "رقم الجوال غير صحيح. مثال: 05XXXXXXXX" };
  if ((await pool.query("select 1 from users where kind = $1 and phone = $2", [kind, phone])).rowCount)
    return { ok: false, status: 409, error: "هذا الجوال مسجّل لدينا. سجّل الدخول بدلاً من ذلك." };
  const r = await issueOtp(phone, "register");
  if (!r.ok) return { ok: false, status: 429, error: "طلبت رموزاً كثيرة. حاول بعد 10 دقائق." };
  return { ok: true, phone, devCode: await latestDevCode(phone) };
}

/** Reads a store application from multipart form data; the server re-validates every field. */
export async function applyPartnerFromForm(fd: FormData): Promise<ApplyResult> {
  return applyPartner(
    {
      ownerName: s(fd, "ownerName"),
      phone: s(fd, "phone"),
      otp: s(fd, "otp"),
      email: s(fd, "email"),
      password: s(fd, "password"),
      tradeName: s(fd, "tradeName"),
      crNumber: s(fd, "crNumber"),
      crExpiry: s(fd, "crExpiry"),
      unifiedNumber: s(fd, "unifiedNumber") || undefined,
      nationalAddress: s(fd, "nationalAddress"),
      city: s(fd, "city"),
      iban: s(fd, "iban"),
      bankName: s(fd, "bankName"),
      storeDescription: s(fd, "storeDescription"),
      termsAccepted: fd.get("terms") === "on",
    },
    { cr: await fromFormFile(fd.get("cr")), ibanCert: await fromFormFile(fd.get("ibanCert")), ownership: await fromFormFile(fd.get("ownership")) },
  );
}

/** Reads a Mufassal application from multipart form data. */
export async function applyMufassalFromForm(fd: FormData): Promise<ApplyResult> {
  return applyMufassal(
    {
      fullName: s(fd, "fullName"),
      nationalId: s(fd, "nationalId"),
      phone: s(fd, "phone"),
      otp: s(fd, "otp"),
      email: s(fd, "email"),
      password: s(fd, "password"),
      freelanceDocNumber: s(fd, "freelanceDocNumber"),
      freelanceDocExpiry: s(fd, "freelanceDocExpiry"),
      region: s(fd, "region"),
      city: s(fd, "city"),
      address: s(fd, "address"),
      iban: s(fd, "iban"),
      bankName: s(fd, "bankName"),
      termsAccepted: fd.get("terms") === "on",
    },
    {
      idDoc: await fromFormFile(fd.get("idDoc")),
      freelanceDoc: await fromFormFile(fd.get("freelanceDoc")),
      ibanCert: await fromFormFile(fd.get("ibanCert")),
      photo: await fromFormFile(fd.get("photo")),
    },
  );
}
