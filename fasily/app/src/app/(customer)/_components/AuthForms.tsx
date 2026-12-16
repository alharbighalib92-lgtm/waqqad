"use client";

import { OtpFlowForm, PhoneField } from "@/components/OtpFlowForm";
import { Field, Input } from "@/components/ui/Field";
import { loginAction, registerAction } from "../actions";

export function RegisterForm() {
  return (
    <OtpFlowForm
      action={registerAction}
      submitLabel="أرسل رمز التحقق"
      confirmLabel="إنشاء الحساب"
      details={(s) => (
        <>
          <Field label="الاسم الكامل">
            <Input name="fullName" autoComplete="name" required minLength={2} maxLength={80} defaultValue={s.fullName} />
          </Field>
          <PhoneField />
          <Field label="البريد الإلكتروني" hint="اختياري، لإرسال الفواتير.">
            <Input name="email" type="email" autoComplete="email" dir="ltr" className="text-right" defaultValue={s.email} />
          </Field>
        </>
      )}
    />
  );
}

export function LoginForm() {
  return (
    <OtpFlowForm action={loginAction} submitLabel="أرسل رمز التحقق" confirmLabel="دخول" details={() => <PhoneField />} />
  );
}
