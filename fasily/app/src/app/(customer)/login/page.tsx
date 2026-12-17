import Link from "next/link";
import { AuthShell } from "../_components/AuthShell";
import { LoginForm } from "../_components/AuthForms";

export const metadata = { title: "تسجيل الدخول" };

export default function LoginPage() {
  return (
    <AuthShell
      title="أهلاً بعودتك"
      lead="ادخل برقم جوالك."
      footer={<>جديد في فَصْلِي؟ <Link href="/register" className="text-ink font-semibold underline underline-offset-4">أنشئ حساباً</Link></>}
    >
      <LoginForm />
    </AuthShell>
  );
}
