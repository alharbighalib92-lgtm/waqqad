import Link from "next/link";
import { AuthShell } from "@/app/(customer)/_components/AuthShell";
import { PasswordLoginForm } from "@/components/PasswordLoginForm";
import { partnerLoginAction } from "../actions";

export const metadata = { title: "دخول الشركاء" };

export default function PartnerLoginPage() {
  return (
    <AuthShell
      logoSub="الشركاء"
      logoHref="/partner"
      title="لوحة المتجر"
      lead="ادخل بجوال المتجر وكلمة المرور، ثم رمز التحقق."
      footer={<>متجر جديد؟ <Link href="/partner/apply" className="text-ink font-semibold underline underline-offset-4">سجّل متجرك</Link></>}
    >
      <PasswordLoginForm action={partnerLoginAction} />
    </AuthShell>
  );
}
