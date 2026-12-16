"use client";

import { useState } from "react";
import Link from "next/link";
import { ApplyWizard } from "@/components/ApplyWizard";
import { PhoneVerify } from "@/components/PhoneVerify";
import { Field, Input, Select, Textarea, Checkbox } from "@/components/ui/Field";
import { FileDrop } from "@/components/ui/FileDrop";
import { BANKS, CITIES } from "@/lib/saudi";
import { applyPartnerAction, sendPartnerOtp } from "../actions";

export function PartnerApplyForm() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const e = errors;
  return (
    <ApplyWizard
      errors={errors}
      onErrors={setErrors}
      submit={applyPartnerAction}
      submitLabel="إرسال الطلب للمراجعة"
      steps={[
        {
          title: "صاحب المنشأة",
          fields: ["ownerName", "phone", "otp", "email", "password"],
          content: (
            <>
              <Field label="اسم صاحب المنشأة" error={e.ownerName}>
                <Input name="ownerName" autoComplete="name" required minLength={2} invalid={!!e.ownerName} />
              </Field>
              <PhoneVerify send={sendPartnerOtp} errors={e} />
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
          title: "المنشأة",
          fields: ["tradeName", "crNumber", "crExpiry", "unifiedNumber", "nationalAddress", "city", "storeDescription"],
          content: (
            <>
              <Field label="الاسم التجاري" error={e.tradeName} hint="كما سيظهر للعملاء بعد اعتماد المتجر.">
                <Input name="tradeName" required minLength={2} invalid={!!e.tradeName} />
              </Field>
              <div className="grid sm:grid-cols-2 gap-5">
                <Field label="رقم السجل التجاري" error={e.crNumber}>
                  <Input name="crNumber" inputMode="numeric" dir="ltr" className="text-right" required pattern="[0-9٠-٩]{10}" invalid={!!e.crNumber} />
                </Field>
                <Field label="تاريخ انتهاء السجل" error={e.crExpiry}>
                  <Input name="crExpiry" type="date" required invalid={!!e.crExpiry} />
                </Field>
              </div>
              <div className="grid sm:grid-cols-2 gap-5">
                <Field label="الرقم الموحد للمنشأة" error={e.unifiedNumber} hint="اختياري، يبدأ بـ 7.">
                  <Input name="unifiedNumber" inputMode="numeric" dir="ltr" className="text-right" invalid={!!e.unifiedNumber} />
                </Field>
                <Field label="العنوان الوطني المختصر" error={e.nationalAddress} hint="مثل RRRD2929">
                  <Input name="nationalAddress" dir="ltr" className="text-right uppercase" required pattern="[A-Za-z]{4}\s?[0-9]{4}" invalid={!!e.nationalAddress} />
                </Field>
              </div>
              <Field label="المدينة" error={e.city}>
                <Select name="city" required defaultValue="" invalid={!!e.city}>
                  <option value="" disabled>اختر المدينة</option>
                  {CITIES.map((c) => <option key={c}>{c}</option>)}
                </Select>
              </Field>
              <Field label="نبذة عن المتجر" error={e.storeDescription} hint="ماذا تفصّل، وما يميّزك.">
                <Textarea name="storeDescription" required minLength={10} invalid={!!e.storeDescription} />
              </Field>
            </>
          ),
        },
        {
          title: "الحساب البنكي",
          fields: ["iban", "bankName"],
          content: (
            <>
              <Field label="رقم الآيبان" error={e.iban} hint="باسم المنشأة. يبدأ بـ SA ويتكوّن من 24 خانة.">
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
          fields: ["cr", "ibanCert", "ownership"],
          content: (
            <>
              <FileDrop name="cr" label="السجل التجاري" required error={e.cr} />
              <FileDrop name="ibanCert" label="شهادة الآيبان من البنك" required error={e.ibanCert} hint="تثبت أن الحساب باسم المنشأة." />
              <FileDrop name="ownership" label="إثبات الملكية أو التفويض" error={e.ownership} hint="مطلوب إذا كان مقدّم الطلب غير مالك السجل." />
            </>
          ),
        },
        {
          title: "الإرسال",
          fields: ["termsAccepted"],
          content: (
            <>
              <p className="t-body text-thread">
                يُراجع فريق فَصْلِي طلبك ومستنداته. لن يظهر متجرك للعملاء ولن يستقبل طلبات قبل اعتماده. ستصلك رسالة عند كل تحديث.
              </p>
              <Checkbox name="terms" required label={<>أوافق على <Link href="/terms" className="underline underline-offset-4">الشروط والأحكام</Link> وسياسة الخصوصية.</>} />
              {e.termsAccepted ? <p className="text-sm text-alert">{e.termsAccepted}</p> : null}
            </>
          ),
        },
      ]}
    />
  );
}
