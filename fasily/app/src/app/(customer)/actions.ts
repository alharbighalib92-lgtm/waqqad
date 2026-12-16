"use server";

import { redirect } from "next/navigation";
import { issueOtp } from "@/server/otp";
import { latestDevCode } from "@/server/sms";
import { normalisePhone } from "@/server/phone";
import { customerExists, loginCustomer, registerCustomer } from "@/server/customers";
import { createSession, revokeSession } from "@/server/session";

export type OtpFlowState = {
  stage: "details" | "code";
  phone?: string;
  fullName?: string;
  email?: string;
  error?: string;
  devCode?: string | null;
};

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function registerAction(prev: OtpFlowState, form: FormData): Promise<OtpFlowState> {
  if (prev.stage === "details" || form.get("resend")) {
    const fullName = form.get("resend") ? prev.fullName ?? "" : str(form, "fullName");
    const email = form.get("resend") ? prev.email ?? "" : str(form, "email");
    const phone = normalisePhone(form.get("resend") ? prev.phone ?? "" : str(form, "phone"));
    if (fullName.length < 2) return { ...prev, stage: "details", error: "اكتب اسمك الكامل." };
    if (!phone) return { ...prev, stage: "details", fullName, email, error: "رقم الجوال غير صحيح. مثال: 05XXXXXXXX" };
    if (await customerExists(phone)) return { stage: "details", fullName, email, error: "هذا الرقم مسجّل لدينا. سجّل الدخول بدلاً من ذلك." };
    const sent = await issueOtp(phone, "register");
    if (!sent.ok) return { stage: "details", fullName, email, error: "طلبت رموزاً كثيرة. حاول بعد 10 دقائق." };
    return { stage: "code", phone, fullName, email, devCode: await latestDevCode(phone) };
  }

  const r = await registerCustomer({ fullName: prev.fullName ?? "", phone: prev.phone ?? "", email: prev.email, otp: str(form, "otp") });
  if (!r.ok) {
    const msg = r.reason === "otp_invalid" ? "الرمز غير صحيح أو انتهت صلاحيته." : r.reason === "phone_taken" ? "هذا الرقم مسجّل لدينا." : "تحقق من البيانات.";
    return { ...prev, error: msg };
  }
  await createSession(r.userId, "customer");
  redirect("/account");
}

export async function loginAction(prev: OtpFlowState, form: FormData): Promise<OtpFlowState> {
  if (prev.stage === "details" || form.get("resend")) {
    const phone = normalisePhone(form.get("resend") ? prev.phone ?? "" : str(form, "phone"));
    if (!phone) return { stage: "details", error: "رقم الجوال غير صحيح. مثال: 05XXXXXXXX" };
    if (!(await customerExists(phone))) return { stage: "details", error: "لا يوجد حساب بهذا الرقم. أنشئ حساباً جديداً." };
    const sent = await issueOtp(phone, "login");
    if (!sent.ok) return { stage: "details", error: "طلبت رموزاً كثيرة. حاول بعد 10 دقائق." };
    return { stage: "code", phone, devCode: await latestDevCode(phone) };
  }
  const r = await loginCustomer({ phone: prev.phone ?? "", otp: str(form, "otp") });
  if (!r.ok) return { ...prev, error: "الرمز غير صحيح أو انتهت صلاحيته." };
  await createSession(r.userId, "customer");
  redirect("/account");
}

export async function logoutAction() {
  await revokeSession("customer");
  redirect("/");
}
