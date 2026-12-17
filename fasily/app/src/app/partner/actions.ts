"use server";

import { redirect } from "next/navigation";
import { applyPartnerFromForm, sendApplicantCode } from "@/server/application-forms";
import { createSession, revokeSession } from "@/server/session";


/** Sends the registration code for a store or Mufassal applicant. */
export async function sendApplicantOtp(kind: "partner" | "mufassal", phoneInput: string) {
  const k = kind === "mufassal" ? "mufassal" : "partner";
  const r = await sendApplicantCode(k, String(phoneInput ?? ""));
  return r.ok ? { ok: true, devCode: r.devCode } : { ok: false, error: r.error };
}

export async function sendPartnerOtp(phone: string) {
  return sendApplicantOtp("partner", phone);
}

export async function applyPartnerAction(fd: FormData) {
  const r = await applyPartnerFromForm(fd);
  if (!r.ok) return { ok: false, errors: r.errors };
  await createSession(r.userId, "partner");
  redirect("/partner");
}

import type { LoginState } from "@/components/PasswordLoginForm";
import { passwordLoginStep } from "@/server/login-flow";

export async function partnerLoginAction(prev: LoginState, fd: FormData): Promise<LoginState> {
  return passwordLoginStep("partner", prev, fd);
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
