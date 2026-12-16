import Link from "next/link";
import { AuthShell } from "@/app/(customer)/_components/AuthShell";
import { MufassalApplyForm } from "../_components/MufassalApplyForm";

export const metadata = { title: "انضم كمفصّل" };

export default function MufassalApplyPage() {
  return (
    <AuthShell
      logoSub="المفصّل"
      logoHref="/mufassal"
      wide
      title="انضم إلى فَصْلِي كمفصّل"
      lead="جهّز الهوية ووثيقة العمل الحر وشهادة الآيبان."
      footer={<>لديك حساب؟ <Link href="/mufassal/login" className="text-ink font-semibold underline underline-offset-4">سجّل الدخول</Link></>}
    >
      <MufassalApplyForm />
    </AuthShell>
  );
}
