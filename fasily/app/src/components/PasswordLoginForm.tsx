"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { OtpInput } from "@/components/ui/OtpInput";
import { Notice } from "@/components/ui/Notice";

export type LoginState = { stage: "details" | "code"; phone?: string; error?: string; devCode?: string | null };

/** Phone + password, then the SMS code (two-factor). Used by stores, Mufassals and the owner portal. */
export function PasswordLoginForm({ action }: { action: (s: LoginState, f: FormData) => Promise<LoginState> }) {
  const [state, formAction, pending] = useActionState(action, { stage: "details" } as LoginState);
  if (state.stage === "code") {
    return (
      <form action={formAction} className="space-y-6">
        <p className="t-body">أدخل الرمز الذي أرسلناه إلى جوالك.</p>
        {state.devCode ? <Notice>بيئة اختبار: الرمز هو <span dir="ltr" className="font-semibold tracking-widest">{state.devCode}</span></Notice> : null}
        <OtpInput autoFocus aria-label="رمز التحقق" />
        {state.error ? <Notice tone="error">{state.error}</Notice> : null}
        <Button type="submit" block size="lg" disabled={pending}>{pending ? "جارٍ التحقق…" : "دخول"}</Button>
      </form>
    );
  }
  return (
    <form action={formAction} className="space-y-5">
      <Field label="رقم الجوال">
        <Input name="phone" type="tel" inputMode="tel" autoComplete="tel" dir="ltr" className="text-right" placeholder="05X XXX XXXX" required />
      </Field>
      <Field label="كلمة المرور">
        <Input name="password" type="password" autoComplete="current-password" dir="ltr" className="text-right" required />
      </Field>
      {state.error ? <Notice tone="error">{state.error}</Notice> : null}
      <Button type="submit" block size="lg" disabled={pending}>{pending ? "جارٍ التحقق…" : "متابعة"}</Button>
    </form>
  );
}
