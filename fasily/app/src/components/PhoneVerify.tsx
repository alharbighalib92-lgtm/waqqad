"use client";

import { useState, useTransition } from "react";
import { Field, Input } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";

/**
 * Phone number with a "send code" button and the 6-digit code field.
 * The code is checked by the server when the whole application is submitted.
 */
export function PhoneVerify({
  send,
  errors,
}: {
  send: (phone: string) => Promise<{ ok: boolean; error?: string; devCode?: string | null }>;
  errors: Record<string, string>;
}) {
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState(false);
  const [msg, setMsg] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="space-y-5">
      <Field label="رقم الجوال" error={errors.phone}>
        <div className="flex gap-2">
          <Input
            name="phone"
            type="tel"
            inputMode="tel"
            dir="ltr"
            className="text-right"
            placeholder="05X XXX XXXX"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            invalid={!!errors.phone}
          />
          <Button
            type="button"
            variant={sent ? "secondary" : "primary"}
            className="shrink-0 h-13"
            disabled={pending || phone.length < 9}
            onClick={() =>
              start(async () => {
                const r = await send(phone);
                if (r.ok) {
                  setSent(true);
                  setMsg({ tone: "info", text: r.devCode ? `أرسلنا الرمز. بيئة اختبار: الرمز هو ${r.devCode}` : "أرسلنا رمز التحقق برسالة نصية." });
                } else setMsg({ tone: "error", text: r.error ?? "تعذّر إرسال الرمز." });
              })
            }
          >
            {sent ? "إعادة الإرسال" : "أرسل الرمز"}
          </Button>
        </div>
      </Field>
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      <Field label="رمز التحقق" error={errors.otp} hint="6 أرقام وصلتك في الرسالة.">
        <Input name="otp" inputMode="numeric" autoComplete="one-time-code" dir="ltr" className="text-right tracking-[0.4em]" maxLength={6} required pattern="[0-9٠-٩]{6}" invalid={!!errors.otp} />
      </Field>
    </div>
  );
}
