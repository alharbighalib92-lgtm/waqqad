"use client";

import { useActionState } from "react";
import { Field, Input, Select } from "@/components/ui/Field";
import { FileDrop } from "@/components/ui/FileDrop";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";

export type UploadState = { ok?: boolean; error?: string };

export function DocumentUploadForm({
  action,
  types,
  expiringType,
}: {
  action: (s: UploadState, f: FormData) => Promise<UploadState>;
  types: { value: string; label: string }[];
  expiringType: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="rounded-[var(--radius-sheet)] border-2 border-ink p-6 sm:p-8 space-y-5">
      <h2 className="t-head">رفع مستند</h2>
      <Field label="نوع المستند">
        <Select name="docType" required defaultValue={types[0]?.value}>
          {types.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </Select>
      </Field>
      <FileDrop name="file" label="الملف" required />
      <Field label="تاريخ انتهاء الوثيقة" hint={`مطلوب لـ ${types.find((t) => t.value === expiringType)?.label ?? ""} فقط.`}>
        <Input name="expiresOn" type="date" />
      </Field>
      {state.error ? <Notice tone="error">{state.error}</Notice> : null}
      {state.ok ? <Notice tone="success">رفعنا المستند. سيعود طلبك للمراجعة إن كان بانتظار مستندات.</Notice> : null}
      <Button type="submit" disabled={pending}>{pending ? "جارٍ الرفع…" : "رفع المستند"}</Button>
    </form>
  );
}
