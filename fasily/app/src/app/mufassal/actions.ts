"use server";

import { redirect } from "next/navigation";
import { applyMufassal } from "@/server/mufassals";
import { fromFormFile } from "@/server/files";
import { createSession, revokeSession } from "@/server/session";
import type { LoginState } from "@/components/PasswordLoginForm";
import { sendApplicantOtp } from "../partner/actions";
import { passwordLoginStep } from "@/server/login-flow";

const s = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function sendMufassalOtp(phone: string) {
  return sendApplicantOtp("mufassal", phone);
}

export async function applyMufassalAction(fd: FormData) {
  const r = await applyMufassal(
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
