import { z } from "zod";

/**
 * Every owner-editable number lives here with its validator and initial value (spec §9.1.1, D23).
 * Business code must read values through getSetting(); it never hard-codes them.
 */
const money = z.number().finite().min(0);
const rate = z.number().finite().min(0).max(1);
const hours = z.number().int().min(1).max(24 * 30);

export const SETTING_DEFAULTS = {
  commission_rate: { schema: rate, initial: 0.12, group: "finance", label: "عمولة فصلي من الطلب", unit: "percent" },
  mufassal_fee_sar: { schema: money, initial: 22, group: "finance", label: "مستحق المفصّل لكل طلب مكتمل", unit: "sar" },
  delivery_commission_rate: { schema: rate, initial: 0, group: "finance", label: "عمولة التوصيل", unit: "percent" },
  service_fee_sar: { schema: money, initial: 0, group: "finance", label: "رسوم الخدمات", unit: "sar" },
  min_order_sar: { schema: money.nullable(), initial: null, group: "finance", label: "الحد الأدنى للطلب", unit: "sar" },
  max_order_sar: { schema: money.nullable(), initial: null, group: "finance", label: "الحد الأعلى للطلب", unit: "sar" },
  sunmi_price_sar: { schema: money, initial: 750, group: "finance", label: "سعر جهاز SUNMI", unit: "sar" },
  fasily_free_measurement_promo: { schema: z.boolean(), initial: false, group: "finance", label: "عرض القياس المجاني من فصلي", unit: "bool" },
  cancel_response_hours: { schema: hours, initial: 48, group: "operations", label: "مهلة رد التاجر على طلب الإلغاء", unit: "hours" },
  issue_report_hours: { schema: hours, initial: 48, group: "operations", label: "مهلة الإبلاغ عن مشكلة بعد التسليم", unit: "hours" },
  doc_expiry_alert_days: {
    schema: z.array(z.number().int().min(1).max(365)).min(1).max(5),
    initial: [30, 7],
    group: "operations",
    label: "التنبيه قبل انتهاء الوثائق",
    unit: "days",
  },
} as const;

export type SettingKey = keyof typeof SETTING_DEFAULTS;
export type SettingValue<K extends SettingKey> = (typeof SETTING_DEFAULTS)[K]["initial"] extends infer I
  ? I extends null ? number | null : I extends readonly number[] ? number[] : I extends boolean ? boolean : I
  : never;

export function isSettingKey(k: string): k is SettingKey {
  return Object.prototype.hasOwnProperty.call(SETTING_DEFAULTS, k);
}

export function isFinancialSetting(k: SettingKey) {
  return SETTING_DEFAULTS[k].group === "finance";
}
