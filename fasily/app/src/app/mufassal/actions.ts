"use server";

import { redirect } from "next/navigation";
import { applyMufassalFromForm } from "@/server/application-forms";
import { createSession, revokeSession } from "@/server/session";
import type { LoginState } from "@/components/PasswordLoginForm";
import { sendApplicantOtp } from "../partner/actions";
import { passwordLoginStep } from "@/server/login-flow";


export async function sendMufassalOtp(phone: string) {
  return sendApplicantOtp("mufassal", phone);
}

export async function applyMufassalAction(fd: FormData) {
  const r = await applyMufassalFromForm(fd);
  if (!r.ok) return { ok: false, errors: r.errors };
  await createSession(r.userId, "mufassal");
  redirect("/mufassal");
}

export async function mufassalLoginAction(prev: LoginState, fd: FormData): Promise<LoginState> {
  return passwordLoginStep("mufassal", prev, fd);
}

export async function mufassalLogoutAction() {
  await revokeSession("mufassal");
  redirect("/mufassal/login");
}

export async function mufassalUploadAction(_: { ok?: boolean; error?: string }, fd: FormData) {
  const { requirePortal } = await import("@/server/access");
  const { handleUpload } = await import("@/server/applicant-actions-core");
  const { revalidatePath } = await import("next/cache");
  const user = await requirePortal("mufassal");
  const r = await handleUpload("mufassal", user.id, fd);
  revalidatePath("/mufassal");
  return r;
}
