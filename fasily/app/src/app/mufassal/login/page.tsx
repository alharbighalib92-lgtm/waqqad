import Link from "next/link";
import { AuthShell } from "@/app/(customer)/_components/AuthShell";
import { PasswordLoginForm } from "@/components/PasswordLoginForm";
import { mufassalLoginAction } from "../actions";

export const metadata = { title: "دخول المفصّل" };

export default function MufassalLoginPage() {
  return (
    <AuthShell
      logoSub="المفصّل"
      logoHref="/mufassal"
      title="لوحة المفصّل"
      lead="ادخل بجوالك وكلمة المرور، ثم رمز التحقق."
      footer={<>جديد؟ <Link href="/mufassal/apply" className="text-ink font-semibold underline underline-offset-4">انضم كمفصّل</Link></>}
    >
      <PasswordLoginForm action={mufassalLoginAction} />
    </AuthShell>
  );
}
