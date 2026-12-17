import Link from "next/link";
import { AuthShell } from "../_components/AuthShell";
import { RegisterForm } from "../_components/AuthForms";

export const metadata = { title: "إنشاء حساب" };

export default function RegisterPage() {
  return (
    <AuthShell
      title="أنشئ حسابك"
      lead="احفظ مقاساتك وعناوينك وتابع طلباتك من مكان واحد."
      footer={<>لديك حساب؟ <Link href="/login" className="text-ink font-semibold underline underline-offset-4">سجّل الدخول</Link></>}
    >
      <RegisterForm />
    </AuthShell>
  );
}
