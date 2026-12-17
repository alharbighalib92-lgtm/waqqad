import Link from "next/link";
import { AuthShell } from "@/app/(customer)/_components/AuthShell";
import { PartnerApplyForm } from "../_components/PartnerApplyForm";

export const metadata = { title: "سجّل متجرك" };

export default function PartnerApplyPage() {
  return (
    <AuthShell
      logoSub="الشركاء"
      logoHref="/partner"
      wide
      title="سجّل متجرك في فَصْلِي"
      lead="خمس خطوات. جهّز السجل التجاري وشهادة الآيبان."
      footer={<>لديك حساب؟ <Link href="/partner/login" className="text-ink font-semibold underline underline-offset-4">سجّل الدخول</Link></>}
    >
      <PartnerApplyForm />
    </AuthShell>
  );
}
