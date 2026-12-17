"use client";

import { useActionState, useState, useTransition } from "react";
import { changeSettingAction, sendSettingsCodeAction, type DecisionState } from "@/app/owner/actions";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Field";
import { OtpInput } from "@/components/ui/OtpInput";
import { Notice } from "@/components/ui/Notice";

/** Edit one setting: new value + an SMS code, unless this session verified one in the last few minutes. */
export function SettingEditor({ settingKey, unit, raw, allowEmpty, verified }: { settingKey: string; unit: string; raw: string; allowEmpty: boolean; verified: boolean }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<DecisionState, FormData>(changeSettingAction, {});
  const [code, setCode] = useState<{ sent: boolean; dev?: string | null; error?: string }>({ sent: false });
  const [sending, start] = useTransition();
  const [confirmed, setConfirmed] = useState(false);

  if (!open) return <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>تعديل</Button>;
  return (
    <form action={action} className="basis-full mt-2 rounded-[var(--radius-field)] bg-paper border border-seam p-5 space-y-4">
      <input type="hidden" name="key" value={settingKey} />
      <div className="grid sm:grid-cols-2 gap-4">
        <label className="block">
          <span className="block text-sm font-semibold mb-2">القيمة الجديدة{unit === "percent" ? " (٪)" : unit === "sar" ? " (ر.س)" : unit === "hours" ? " (ساعة)" : unit === "days" ? " (أيام، افصل بفاصلة)" : ""}</span>
          {unit === "bool" ? (
            <Select name="value" defaultValue={raw}>
              <option value="true">مفعّل</option>
              <option value="false">متوقف</option>
            </Select>
          ) : (
            <Input name="value" defaultValue={raw} dir="ltr" inputMode={unit === "days" ? "text" : "decimal"} required={!allowEmpty} placeholder={allowEmpty ? "فارغ = بلا حد" : undefined} />
          )}
        </label>
        <div>
          <span className="block text-sm font-semibold mb-2">رمز التحقق</span>
          {verified ? (
            <p className="h-13 flex items-center t-small">تم التحقق في هذه الجلسة.</p>
          ) : code.sent ? (
            <OtpInput className="w-full h-13 rounded-[var(--radius-field)] bg-linen text-center text-xl tracking-[0.5em] font-semibold outline-none border border-transparent focus:border-ink" />
          ) : (
            <Button type="button" variant="primary" block disabled={sending} onClick={() => start(async () => {
              const r = await sendSettingsCodeAction();
              setCode(r.ok ? { sent: true, dev: r.devCode } : { sent: false, error: r.error });
            })}>إرسال رمز إلى جوالي</Button>
          )}
          {code.dev ? <p className="t-small mt-1.5">بيئة اختبار: الرمز هو <span dir="ltr" className="font-semibold text-ink">{code.dev}</span></p> : null}
        </div>
      </div>
      <label className="flex items-start gap-3 cursor-pointer">
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="size-5 mt-0.5 accent-ink" />
        <span>أفهم أن التغيير يُطبَّق على الطلبات الجديدة فقط، ولا يغيّر أي طلب قائم.</span>
      </label>
      <div className="flex gap-2">
        <Button disabled={pending || !(verified || code.sent) || !confirmed}>حفظ التغيير</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>إغلاق</Button>
      </div>
      {code.error ? <Notice tone="error">{code.error}</Notice> : null}
      {state.error ? <Notice tone="error">{state.error}</Notice> : null}
      {state.ok ? <Notice tone="success">حُفظ التغيير وسُجّل في السجل.</Notice> : null}
    </form>
  );
}
