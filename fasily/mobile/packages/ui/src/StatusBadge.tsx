import { View } from "react-native";
import { T } from "./Text";
import { color, font, radius } from "./tokens";

export type AccountStatus = "pending" | "under_review" | "documents_required" | "approved" | "rejected" | "suspended";

export const STATUS_LABEL: Record<AccountStatus, string> = {
  pending: "تحت المراجعة",
  under_review: "جاري التحقق",
  documents_required: "يحتاج مستندات",
  approved: "معتمد",
  rejected: "مرفوض",
  suspended: "موقوف",
};

/** What each status means for the applicant, in one line. */
export const STATUS_EXPLAIN: Record<AccountStatus, string> = {
  pending: "استلمنا طلبك وسيبدأ فريق التحقق مراجعته قريباً.",
  under_review: "فريق التحقق يراجع مستنداتك الآن.",
  documents_required: "نحتاج منك مستنداً إضافياً أو أوضح. ارفعه من الأسفل.",
  approved: "حسابك معتمد. أهلاً بك في فَصْلِي.",
  rejected: "لم يُقبل الطلب. السبب مكتوب أدناه.",
  suspended: "الحساب موقوف حالياً. السبب مكتوب أدناه.",
};

export function StatusBadge({ status, inverse }: { status: AccountStatus; inverse?: boolean }) {
  // On ink the brand green and red are too dark to read, so the inverse badge uses lighter tints of them.
  const good = inverse ? color.okOnInk : color.ok;
  const bad = inverse ? color.alertOnInk : color.alert;
  const fg = status === "approved" ? good : status === "rejected" || status === "suspended" ? bad : inverse ? color.paper : color.ink;
  return (
    <View accessibilityLabel={`الحالة: ${STATUS_LABEL[status]}`} style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1.5, borderColor: fg, borderRadius: radius.pill, paddingHorizontal: 12, height: 32 }}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: fg }} />
      <T style={{ fontFamily: font.bodySemi, fontSize: 13.5, lineHeight: 20 }} tone={fg}>{STATUS_LABEL[status]}</T>
    </View>
  );
}
