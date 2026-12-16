import { AuthShell } from "@/app/(customer)/_components/AuthShell";
import { PasswordLoginForm } from "@/components/PasswordLoginForm";
import { ownerLoginAction } from "../actions";

export const metadata = { title: "إدارة فَصْلِي" };

export default function OwnerLoginPage() {
  return (
    <AuthShell logoSub="الإدارة" logoHref="/owner" title="إدارة فَصْلِي" lead="للمالك وفريق الإدارة فقط. يُطلب رمز تحقق في كل دخول.">
      <PasswordLoginForm action={ownerLoginAction} />
    </AuthShell>
  );
}
