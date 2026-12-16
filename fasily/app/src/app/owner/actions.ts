"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { LoginState } from "@/components/PasswordLoginForm";
import { startPasswordLogin, finishPasswordLogin } from "@/server/auth";
import { latestDevCode } from "@/server/sms";
import { createSession, getSession, revokeSession } from "@/server/session";
import { transition, type AccountKind } from "@/server/accounts";
import { createStaff, setStaffDisabled, setStaffPermissions } from "@/server/staff";
import { changeSetting } from "@/server/settings-admin";
import { isSettingKey } from "@/server/settings-catalog";
import { issueOtp } from "@/server/otp";
import type { AccountStatus } from "@/components/ui/StatusBadge";

const s = (f: FormData, k: string) => String(f.get(k) ?? "");

async function me() {
  const x = await getSession("owner");
  if (!x) redirect("/owner/login");
  return x.user;
}

export async function ownerLoginAction(prev: LoginState, fd: FormData): Promise<LoginState> {
  const kinds = ["owner", "staff"] as const;
  if (prev.stage === "details") {
    const r = await startPasswordLogin([...kinds], s(fd, "phone"), s(fd, "password"));
    if (!r.ok) return { stage: "details", error: r.reason === "locked" ? "محاولات كثيرة خاطئة. حاول بعد 15 دقيقة." : r.reason === "rate_limited" ? "طلبت رموزاً كثيرة. حاول بعد 10 دقائق." : "رقم الجوال أو كلمة المرور غير صحيحة." };
    return { stage: "code", phone: r.phone, devCode: await latestDevCode(r.phone) };
  }
  const r = await finishPasswordLogin([...kinds], prev.phone ?? "", s(fd, "otp"));
  if (!r.ok) return { ...prev, error: "الرمز غير صحيح أو انتهت صلاحيته." };
  await createSession(r.userId, "owner");
  redirect("/owner");
}

export async function ownerLogoutAction() {
  await revokeSession("owner");
  redirect("/owner/login");
}

export type DecisionState = { error?: string; ok?: boolean };

const TRANSITION_ERRORS: Record<string, string> = {
  not_allowed: "هذا الإجراء غير متاح في حالة الحساب الحالية.",
  reason_required: "اكتب السبب؛ سيظهر لصاحب الطلب.",
  forbidden: "ليست لديك صلاحية هذا الإجراء.",
  conflict: "غيّر شخص آخر حالة الطلب للتو. حدّث الصفحة.",
  not_found: "الطلب غير موجود.",
};

export async function decideAction(_: DecisionState, fd: FormData): Promise<DecisionState> {
  const user = await me();
  const kind = s(fd, "kind") as AccountKind;
  const id = s(fd, "id");
  const r = await transition({ kind, id, to: s(fd, "to") as AccountStatus, actorUserId: user.id, reason: s(fd, "reason") });
  revalidatePath(`/owner/applications/${kind}/${id}`);
  return r.ok ? { ok: true } : { error: TRANSITION_ERRORS[r.reason] };
}

export async function createStaffAction(_: DecisionState, fd: FormData): Promise<DecisionState> {
  const user = await me();
  const r = await createStaff({ fullName: s(fd, "fullName"), phone: s(fd, "phone"), password: s(fd, "password") }, user.id);
  revalidatePath("/owner/staff");
  if (r.ok) return { ok: true };
  const msg: Record<string, string> = {
    forbidden: "ليست لديك صلاحية إدارة الموظفين.",
    invalid_name: "اكتب اسم الموظف.",
    invalid_phone: "رقم الجوال غير صحيح.",
    weak_password: "كلمة المرور 8 أحرف على الأقل وفيها حرف ورقم.",
    phone_taken: "هذا الجوال مسجّل لموظف آخر.",
  };
  return { error: msg[r.error] ?? "تعذّر إنشاء الموظف." };
}

export async function savePermissionsAction(fd: FormData) {
  const user = await me();
  await setStaffPermissions(s(fd, "userId"), fd.getAll("permission").map(String), user.id);
  revalidatePath("/owner/staff");
}

export async function toggleStaffAction(fd: FormData) {
  const user = await me();
  await setStaffDisabled(s(fd, "userId"), s(fd, "disable") === "1", user.id);
  revalidatePath("/owner/staff");
}

export async function sendSettingsCodeAction(): Promise<{ ok: boolean; devCode?: string | null; error?: string }> {
  const user = await me();
  const r = await issueOtp(user.phone, "settings_2fa");
  if (!r.ok) return { ok: false, error: "طلبت رموزاً كثيرة. حاول بعد 10 دقائق." };
  return { ok: true, devCode: await latestDevCode(user.phone) };
}

export async function changeSettingAction(_: DecisionState, fd: FormData): Promise<DecisionState> {
  const user = await me();
  const key = s(fd, "key");
  if (!isSettingKey(key)) return { error: "إعداد غير معروف." };
  const r = await changeSetting({ key, raw: s(fd, "value"), actorUserId: user.id, otp: s(fd, "otp") });
  revalidatePath("/owner/settings");
  if (r.ok) return { ok: true };
  return { error: r.error === "forbidden" ? "ليست لديك صلاحية تعديل هذا الإعداد." : r.error === "otp_invalid" ? "رمز التحقق غير صحيح أو انتهت صلاحيته." : "القيمة غير صحيحة." };
}
