"use client";

import { useState } from "react";
import Link from "next/link";
import { ApplyWizard } from "@/components/ApplyWizard";
import { PhoneVerify } from "@/components/PhoneVerify";
import { Field, Input, Select, Checkbox } from "@/components/ui/Field";
import { FileDrop } from "@/components/ui/FileDrop";
import { BANKS, CITIES, REGIONS } from "@/lib/saudi";
import { applyMufassalAction, sendMufassalOtp } from "../actions";

export function MufassalApplyForm() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const e = errors;
  return (
    <ApplyWizard
      errors={errors}
      onErrors={setErrors}
      submit={applyMufassalAction}
      submitLabel="إرسال الطلب للمراجعة"
      steps={[
        {
          title: "بياناتك",
          fields: ["fullName", "nationalId", "phone", "otp", "email", "password"],
          content: (
            <>
              <Field label="الاسم الكامل" error={e.fullName} hint="كما في الهوية.">
                <Input name="fullName" autoComplete="name" required minLength={5} invalid={!!e.fullName} />
              </Field>
              <Field label="رقم الهوية الوطنية أو الإقامة" error={e.nationalId}>
                <Input name="nationalId" inputMode="numeric" dir="ltr" className="text-right" required pattern="[0-9٠-٩]{10}" invalid={!!e.nationalId} />
              </Field>
              <PhoneVerify send={sendMufassalOtp} errors={e} />
              <Field label="البريد الإلكتروني" error={e.email}>
                <Input name="email" type="email" dir="ltr" className="text-right" autoComplete="email" required invalid={!!e.email} />
              </Field>
              <Field label="كلمة المرور" error={e.password} hint="8 أحرف على الأقل، فيها حرف ورقم.">
                <Input name="password" type="password" autoComplete="new-password" dir="ltr" className="text-right" required minLength={8} invalid={!!e.password} />
              </Field>
            </>
          ),
        },
        {
          title: "وثيقة العمل الحر",
          fields: ["freelanceDocNumber", "freelanceDocExpiry"],
          content: (
            <>
              <p className="t-small -mt-2">يجب أن تكون الوثيقة سارية ومناسبة لنشاط القياس والتفصيل.</p>
              <Field label="رقم الوثيقة" error={e.freelanceDocNumber}>
                <Input name="freelanceDocNumber" dir="ltr" className="text-right" required minLength={4} invalid={!!e.freelanceDocNumber} />
              </Field>
              <Field label="تاريخ الانتهاء" error={e.freelanceDocExpiry}>
                <Input name="freelanceDocExpiry" type="date" required invalid={!!e.freelanceDocExpiry} />
              </Field>
            </>
          ),
        },
        {
          title: "منطقة العمل",
          fields: ["region", "city", "address"],
          content: (
            <>
              <Field label="المنطقة" error={e.region}>
                <Select name="region" required defaultValue="" invalid={!!e.region}>
                  <option value="" disabled>اختر المنطقة</option>
                  {REGIONS.map((r) => <option key={r}>{r}</option>)}
                </Select>
              </Field>
              <Field label="المدينة" error={e.city} hint="ستصلك طلبات القياس في هذه المدينة.">
                <Select name="city" required defaultValue="" invalid={!!e.city}>
                  <option value="" disabled>اختر المدينة</option>
                  {CITIES.map((c) => <option key={c}>{c}</option>)}
                </Select>
              </Field>
              <Field label="العنوان" error={e.address}>
                <Input name="address" required minLength={5} invalid={!!e.address} />
              </Field>
            </>
          ),
        },
        {
          title: "الحساب البنكي",
          fields: ["iban", "bankName"],
          content: (
            <>
              <Field label="رقم الآيبان" error={e.iban} hint="باسمك. تُحوَّل إليه مستحقاتك.">
                <Input name="iban" dir="ltr" className="text-right uppercase tracking-wider" required minLength={24} placeholder="SA00 0000 0000 0000 0000 0000" invalid={!!e.iban} />
              </Field>
              <Field label="البنك" error={e.bankName}>
                <Select name="bankName" required defaultValue="" invalid={!!e.bankName}>
                  <option value="" disabled>اختر البنك</option>
                  {BANKS.map((b) => <option key={b}>{b}</option>)}
                </Select>
              </Field>
            </>
          ),
        },
        {
          title: "المستندات",
          fields: ["idDoc", "freelanceDoc", "ibanCert", "photo"],
          content: (
            <>
              <FileDrop name="idDoc" label="صورة الهوية أو الإقامة" required error={e.idDoc} />
              <FileDrop name="freelanceDoc" label="وثيقة العمل الحر" required error={e.freelanceDoc} />
              <FileDrop name="ibanCert" label="شهادة الآيبان من البنك" required error={e.ibanCert} />
              <FileDrop name="photo" label="صورة شخصية" error={e.photo} hint="اختيارية الآن، وقد نطلبها لاحقاً ليتعرّف عليك العميل." />
            </>
          ),
        },
        {
          title: "الإرسال",
          fields: ["termsAccepted"],
          content: (
            <>
              <p className="t-body text-thread">يُراجع فريق فَصْلِي هويتك ووثيقتك. لن تصلك أي طلبات قياس قبل اعتماد حسابك.</p>
              <Checkbox name="terms" required label={<>أوافق على <Link href="/terms" className="underline underline-offset-4">الشروط والأحكام</Link> وسياسة الخصوصية.</>} />
              {e.termsAccepted ? <p className="text-sm text-alert">{e.termsAccepted}</p> : null}
            </>
          ),
        },
      ]}
    />
  );
}
