import { BANKS, CITIES, REGIONS } from "@fasily/api";
import type { ApplicantAppConfig } from "@fasily/applicant";

/** The Mufassal (home-visit measurer) app. Fields and names match the server's Mufassal application exactly. */
export const config: ApplicantAppConfig = {
  portal: "mufassal",
  storageKey: "fasily.mufassal.session",
  sub: "للمفصّل",
  hero: "tape",
  heroIcon: "tape",
  welcomeTitle: "مقاسات دقيقة،\nتصل بها إلى بيوت العملاء.",
  welcomeBody: "انضم مفصّلاً معتمداً، وبعد اعتماد حسابك تصلك طلبات القياس في مدينتك.",
  promises: ["نتحقق من هويتك ووثيقة العمل الحر قبل أي طلب.", "مستحقاتك تُحوَّل إلى آيبانك باسمك.", "تتابع حالة طلبك وكل ملاحظة عليه من هنا."],
  applyLabel: "انضم كمفصّل",
  submitLabel: "إرسال الطلب للمراجعة",
  steps: [
    {
      title: "بياناتك",
      fields: [
        { kind: "text", name: "fullName", label: "الاسم الكامل", hint: "كما في الهوية.", autoComplete: "name" },
        { kind: "text", name: "nationalId", label: "رقم الهوية الوطنية أو الإقامة", keyboard: "numeric", ltr: true, placeholder: "10 أرقام" },
        { kind: "phone" },
        { kind: "text", name: "email", label: "البريد الإلكتروني", keyboard: "email-address", ltr: true, autoComplete: "email" },
        { kind: "text", name: "password", label: "كلمة المرور", hint: "8 أحرف على الأقل، فيها حرف ورقم.", secure: true, ltr: true, autoComplete: "new-password" },
      ],
    },
    {
      title: "وثيقة العمل الحر",
      intro: "يجب أن تكون الوثيقة سارية ومناسبة لنشاط القياس والتفصيل.",
      fields: [
        { kind: "text", name: "freelanceDocNumber", label: "رقم الوثيقة", ltr: true },
        { kind: "date", name: "freelanceDocExpiry", label: "تاريخ الانتهاء" },
      ],
    },
    {
      title: "منطقة العمل",
      fields: [
        { kind: "pick", name: "region", label: "المنطقة", options: REGIONS },
        { kind: "pick", name: "city", label: "المدينة", hint: "ستصلك طلبات القياس في هذه المدينة.", options: CITIES },
        { kind: "text", name: "address", label: "العنوان" },
      ],
    },
    {
      title: "الحساب البنكي",
      fields: [
        { kind: "text", name: "iban", label: "رقم الآيبان", hint: "باسمك. تُحوَّل إليه مستحقاتك.", ltr: true, uppercase: true, placeholder: "SA00 0000 0000 0000 0000 0000" },
        { kind: "pick", name: "bankName", label: "البنك", options: BANKS },
      ],
    },
    {
      title: "المستندات",
      fields: [
        { kind: "file", name: "idDoc", label: "صورة الهوية أو الإقامة" },
        { kind: "file", name: "freelanceDoc", label: "وثيقة العمل الحر" },
        { kind: "file", name: "ibanCert", label: "شهادة الآيبان من البنك" },
        { kind: "file", name: "photo", label: "صورة شخصية", hint: "قد نطلبها لاحقاً ليتعرّف عليك العميل.", optional: true },
      ],
    },
    {
      title: "الإرسال",
      intro: "يُراجع فريق فَصْلِي هويتك ووثيقتك. لن تصلك أي طلبات قياس قبل اعتماد حسابك.",
      fields: [{ kind: "terms", text: "" }],
    },
  ],
};
