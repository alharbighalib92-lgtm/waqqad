"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { decideAction, type DecisionState } from "@/app/owner/actions";

type Option = { to: string; label: string; tone: "primary" | "secondary" | "danger"; needsReason: boolean };

/** The reviewer's decision panel. Reasons are shown to the applicant, so the field says so. */
export function Decision({ kind, id, options }: { kind: string; id: string; options: Option[] }) {
  const [state, action, pending] = useActionState<DecisionState, FormData>(decideAction, {});
  const [chosen, setChosen] = useState<Option | null>(null);
  // A saved decision changes the account's status, so the open reason form belongs to the old status: close it.
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state.ok) setChosen(null);
  }
  if (options.length === 0) return <p className="t-small">لا توجد إجراءات متاحة لك في هذه الحالة.</p>;
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      {chosen?.needsReason ? (
        <>
          <label className="block">
            <span className="block font-semibold mb-2">السبب ({chosen.label})</span>
            <Textarea name="reason" required autoFocus placeholder="يظهر هذا النص لصاحب الطلب." />
          </label>
          <div className="flex gap-2">
            <Button name="to" value={chosen.to} variant={chosen.tone} disabled={pending}>تأكيد: {chosen.label}</Button>
            <Button type="button" variant="ghost" onClick={() => setChosen(null)}>إلغاء</Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          {options.map((o) =>
            o.needsReason ? (
              <Button key={o.to} type="button" variant={o.tone} onClick={() => setChosen(o)} disabled={pending}>{o.label}</Button>
            ) : (
              <Button key={o.to} name="to" value={o.to} variant={o.tone} disabled={pending}>{o.label}</Button>
            ),
          )}
        </div>
      )}
      {state.error ? <Notice tone="error">{state.error}</Notice> : null}
      {state.ok ? <Notice tone="success">حُفظ القرار وسُجّل في السجل.</Notice> : null}
    </form>
  );
}
