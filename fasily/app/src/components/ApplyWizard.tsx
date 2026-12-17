"use client";

import { useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { SeamProgress } from "@/components/ui/Seam";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";

export type WizardResult = { ok: boolean; errors?: Record<string, string> };
export type WizardStep = { title: string; fields: string[]; content: ReactNode };

/**
 * Multi-step application inside ONE form: every step stays mounted (hidden when inactive),
 * so nothing typed or chosen is lost, and the server receives everything in one submission.
 * Submission goes through onSubmit (not <form action>) so React does not reset the fields on error.
 */
export function ApplyWizard({
  steps,
  submit,
  submitLabel,
  errors,
  onErrors,
}: {
  steps: WizardStep[];
  submit: (fd: FormData) => Promise<WizardResult | void>;
  submitLabel: string;
  errors: Record<string, string>;
  onErrors: (e: Record<string, string>) => void;
}) {
  const [step, setStep] = useState(0);
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState<string | null>(null);
  const sets = useRef<(HTMLFieldSetElement | null)[]>([]);
  const last = step === steps.length - 1;

  function stepValid(i: number) {
    const fs = sets.current[i];
    if (!fs) return true;
    const els = Array.from(fs.elements) as HTMLInputElement[];
    for (const el of els) {
      if (typeof el.checkValidity === "function" && !el.checkValidity()) {
        el.reportValidity();
        return false;
      }
    }
    return true;
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!stepValid(step)) return;
    if (!last) {
      setStep(step + 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    for (let i = 0; i < steps.length; i++) {
      // Validation of a hidden step needs it visible to focus the field.
      if (sets.current[i] && !Array.from(sets.current[i]!.elements).every((el) => (el as HTMLInputElement).checkValidity?.() ?? true)) {
        setStep(i);
        setTimeout(() => stepValid(i), 0);
        return;
      }
    }
    const fd = new FormData(e.currentTarget);
    setFailed(null);
    start(async () => {
      const r = await submit(fd);
      if (r && !r.ok) {
        const errs = r.errors ?? {};
        onErrors(errs);
        const first = steps.findIndex((s) => s.fields.some((f) => errs[f]));
        if (first >= 0) setStep(first);
        setFailed(errs._form ?? "راجع الحقول المظللة بالأحمر.");
      }
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-8">
      <SeamProgress steps={steps.map((s) => s.title)} current={step} />
      {steps.map((s, i) => (
        <fieldset
          key={s.title}
          ref={(el) => {
            sets.current[i] = el;
          }}
          hidden={i !== step}
          disabled={pending}
          className="space-y-5"
        >
          <legend className="t-head mb-5">{s.title}</legend>
          {s.content}
        </fieldset>
      ))}
      {failed && Object.keys(errors).length ? <Notice tone="error">{failed}</Notice> : null}
      <div className="flex gap-3">
        {step > 0 ? (
          <Button type="button" variant="secondary" size="lg" onClick={() => setStep(step - 1)} disabled={pending}>
            السابق
          </Button>
        ) : null}
        <Button type="submit" size="lg" className="flex-1" disabled={pending}>
          {pending ? "جارٍ الإرسال…" : last ? submitLabel : "التالي"}
        </Button>
      </div>
    </form>
  );
}
