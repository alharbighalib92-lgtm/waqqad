"use server";

import { redirect } from "next/navigation";
import { applyPartner } from "@/server/partners";
import { fromFormFile } from "@/server/files";
import { createSession, revokeSession } from "@/server/session";
import { normalisePhone } from "@/server/phone";
import { issueOtp } from "@/server/otp";
import { latestDevCode } from "@/server/sms";
import { pool } from "@/db/client";
import { startPasswordLogin, finishPasswordLogin } from "@/server/auth";

const s = (f: FormData, k: string) => String(f.get(k) ?? "");

/** Sends the registration code for a store or Mufassal applicant. */
export async function sendApplicantOtp(kind: "partner" | "mufassal", phoneInput: string) {
  const phone = normalisePhone(phoneInput);
  if (!phone) return { ok: false, error: "رقم الجوال غير صحيح. مثال: 05XXXXXXXX" };
  if ((await pool.query("select 1 from users where kind = $1 and phone = $2", [kind, phone])).rowCount)
    return { ok: false, error: "هذا الجوال مسجّل لدينا. سجّل الدخول بدلاً من ذلك." };
  const r = await issueOtp(phone, "register");
  if (!r.ok) return { ok: false, error: "طلبت رموزاً كثيرة. حاول بعد 10 دقائق." };
  return { ok: true, devCode: await latestDevCode(phone) };
}

export async function sendPartnerOtp(phone: string) {
  return sendApplicantOtp("partner", phone);
}

export async function applyPartnerAction(fd: FormData) {
  const r = await applyPartner(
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
  if (!r.ok) return { ok: false, errors: r.errors };
  await createSession(r.userId, "partner");
  redirect("/partner");
}

import type { LoginState } from "@/components/PasswordLoginForm";

export async function partnerLoginAction(prev: LoginState, fd: FormData): Promise<LoginState> {
  return passwordLogin("partner", prev, fd);
}

export async function passwordLogin(portal: "partner" | "mufassal", prev: LoginState, fd: FormData): Promise<LoginState> {
  if (prev.stage === "details") {
    const r = await startPasswordLogin([portal], s(fd, "phone"), s(fd, "password"));
    if (!r.ok)
      return { stage: "details", error: r.reason === "locked" ? "محاولات كثيرة خاطئة. حاول بعد 15 دقيقة." : r.reason === "rate_limited" ? "طلبت رموزاً كثيرة. حاول بعد 10 دقائق." : "رقم الجوال أو كلمة المرور غير صحيحة." };
    return { stage: "code", phone: r.phone, devCode: await latestDevCode(r.phone) };
  }
  const r = await finishPasswordLogin([portal], prev.phone ?? "", s(fd, "otp"));
  if (!r.ok) return { ...prev, error: "الرمز غير صحيح أو انتهت صلاحيته." };
  await createSession(r.userId, portal);
  redirect(`/${portal}`);
}

export async function partnerLogoutAction() {
  await revokeSession("partner");
  redirect("/partner/login");
}

export async function partnerUploadAction(_: { ok?: boolean; error?: string }, fd: FormData) {
  const { requirePortal } = await import("@/server/access");
  const { handleUpload } = await import("@/server/applicant-actions-core");
  const { revalidatePath } = await import("next/cache");
  const user = await requirePortal("partner");
  const r = await handleUpload("partner", user.id, fd);
  revalidatePath("/partner");
  return r;
}
