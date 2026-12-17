"use client";

import { useActionState } from "react";
import { createStaffAction, type DecisionState } from "@/app/owner/actions";
import { Field, Input } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";

export function CreateStaffForm() {
  const [state, action, pending] = useActionState<DecisionState, FormData>(createStaffAction, {});
  return (
    <form action={action} className="grid sm:grid-cols-3 gap-4 items-end">
      <Field label="اسم الموظف"><Input name="fullName" required autoComplete="off" /></Field>
      <Field label="الجوال"><Input name="phone" required inputMode="tel" dir="ltr" placeholder="05XXXXXXXX" autoComplete="off" /></Field>
      <Field label="كلمة مرور مؤقتة" hint="8 أحرف على الأقل، فيها حرف ورقم."><Input name="password" type="password" required autoComplete="new-password" /></Field>
      <div className="sm:col-span-3 flex items-center gap-4">
        <Button disabled={pending}>إضافة الموظف</Button>
        <span className="t-small">يبدأ الموظف بلا أي صلاحية حتى تمنحه إياها.</span>
      </div>
      {state.error ? <div className="sm:col-span-3"><Notice tone="error">{state.error}</Notice></div> : null}
      {state.ok ? <div className="sm:col-span-3"><Notice tone="success">أُضيف الموظف. امنحه الصلاحيات التي يحتاجها فقط.</Notice></div> : null}
    </form>
  );
}
