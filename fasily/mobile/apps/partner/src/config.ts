import { BANKS, CITIES } from "@fasily/api";
import { StoreTools } from "./components/StoreTools";
import type { ApplicantAppConfig } from "@fasily/applicant";

/** The store-owner app. Fields and names match the server's store application exactly. */
export const config: ApplicantAppConfig = {
  portal: "partner",
  storageKey: "fasily.partner.session",
  sub: "للتجار",
  hero: "thobe",
  heroIcon: "store",
  welcomeTitle: "متجرك للتفصيل،\nأمام عملاء يبحثون عنه.",
  welcomeBody: "سجّل متجرك، وبعد اعتماده يظهر للعملاء ويستقبل طلبات التفصيل.",
  promises: ["نراجع السجل التجاري والآيبان قبل ظهور أي متجر.", "مستنداتك في تخزين خاص لا يطّلع عليه إلا فريق التحقق.", "تتابع حالة طلبك وكل ملاحظة عليه من هنا."],
  approvedPanel: StoreTools,
  applyLabel: "سجّل متجرك",
  submitLabel: "إرسال الطلب للمراجعة",
  steps: [
    {
      title: "صاحب المنشأة",
      fields: [
        { kind: "text", name: "ownerName", label: "اسم صاحب المنشأة", autoComplete: "name" },
        { kind: "phone" },
        { kind: "text", name: "email", label: "البريد الإلكتروني", keyboard: "email-address", ltr: true, autoComplete: "email" },
        { kind: "text", name: "password", label: "كلمة المرور", hint: "8 أحرف على الأقل، فيها حرف ورقم.", secure: true, ltr: true, autoComplete: "new-password" },
      ],
    },
    {
      title: "المنشأة",
      fields: [
        { kind: "text", name: "tradeName", label: "الاسم التجاري", hint: "كما سيظهر للعملاء بعد اعتماد المتجر." },
        { kind: "text", name: "crNumber", label: "رقم السجل التجاري", keyboard: "numeric", ltr: true, placeholder: "10 أرقام" },
        { kind: "date", name: "crExpiry", label: "تاريخ انتهاء السجل" },
        { kind: "text", name: "unifiedNumber", label: "الرقم الموحد للمنشأة", hint: "يبدأ بـ 7.", keyboard: "numeric", ltr: true, optional: true },
        { kind: "text", name: "nationalAddress", label: "العنوان الوطني المختصر", hint: "مثل RRRD2929", ltr: true, uppercase: true },
        { kind: "pick", name: "city", label: "المدينة", options: CITIES },
        { kind: "text", name: "storeDescription", label: "نبذة عن المتجر", hint: "ماذا تفصّل، وما يميّزك.", multiline: true },
      ],
    },
    {
      title: "الحساب البنكي",
      fields: [
        { kind: "text", name: "iban", label: "رقم الآيبان", hint: "باسم المنشأة. يبدأ بـ SA ويتكوّن من 24 خانة.", ltr: true, uppercase: true, placeholder: "SA00 0000 0000 0000 0000 0000" },
        { kind: "pick", name: "bankName", label: "البنك", options: BANKS },
      ],
    },
    {
      title: "المستندات",
      fields: [
        { kind: "file", name: "cr", label: "السجل التجاري" },
        { kind: "file", name: "ibanCert", label: "شهادة الآيبان من البنك", hint: "تثبت أن الحساب باسم المنشأة." },
        { kind: "file", name: "ownership", label: "إثبات الملكية أو التفويض", hint: "مطلوب إذا كان مقدّم الطلب غير مالك السجل.", optional: true },
      ],
    },
    {
      title: "الإرسال",
      intro: "يُراجع فريق فَصْلِي طلبك ومستنداته. لن يظهر متجرك للعملاء ولن يستقبل طلبات قبل اعتماده. ستصلك رسالة عند كل تحديث.",
      fields: [{ kind: "terms", text: "" }],
    },
  ],
};
