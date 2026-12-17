"use client";

import { useActionState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { OtpInput } from "@/components/ui/OtpInput";
import { Notice } from "@/components/ui/Notice";

export type OtpState = { stage: "details" | "code"; phone?: string; fullName?: string; email?: string; error?: string; devCode?: string | null };

function displayPhone(p?: string) {
  if (!p) return "";
  const l = "0" + p.replace(/^\+966/, "");
  return `${l.slice(0, 3)} ${l.slice(3, 6)} ${l.slice(6)}`;
}

/** Two-stage form: details (with phone) → 6-digit code. The same action handles both stages. */
export function OtpFlowForm({
  action,
  details,
  submitLabel,
  confirmLabel,
}: {
  action: (s: OtpState, f: FormData) => Promise<OtpState>;
  details: (state: OtpState) => ReactNode;
  submitLabel: string;
  confirmLabel: string;
}) {
  const [state, formAction, pending] = useActionState(action, { stage: "details" } as OtpState);

  if (state.stage === "code") {
    return (
      <form action={formAction} className="space-y-6">
        <p className="t-body">
          أرسلنا رمزاً من 6 أرقام إلى <span dir="ltr" className="font-semibold">{displayPhone(state.phone)}</span>
        </p>
        {state.devCode ? (
          <Notice>بيئة اختبار: الرمز هو <span dir="ltr" className="font-semibold tracking-widest">{state.devCode}</span></Notice>
        ) : null}
        <OtpInput autoFocus aria-label="رمز التحقق" />
        {state.error ? <Notice tone="error">{state.error}</Notice> : null}
        <Button type="submit" block size="lg" disabled={pending}>
          {pending ? "جارٍ التحقق…" : confirmLabel}
        </Button>
        <Button type="submit" name="resend" value="1" variant="ghost" block formNoValidate disabled={pending}>
          إرسال رمز جديد
        </Button>
      </form>
    );
  }

  return (
    <form action={formAction} className="space-y-5">
      {details(state)}
      {state.error ? <Notice tone="error">{state.error}</Notice> : null}
      <Button type="submit" block size="lg" disabled={pending}>
        {pending ? "جارٍ الإرسال…" : submitLabel}
      </Button>
    </form>
  );
}

export function PhoneField({ defaultValue }: { defaultValue?: string }) {
  return (
    <Field label="رقم الجوال" hint="سنرسل لك رمز تحقق برسالة نصية.">
      <Input name="phone" type="tel" inputMode="tel" autoComplete="tel" dir="ltr" placeholder="05X XXX XXXX" required defaultValue={defaultValue} className="text-right" />
    </Field>
  );
}
