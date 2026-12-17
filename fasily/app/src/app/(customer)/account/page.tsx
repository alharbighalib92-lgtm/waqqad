import { requirePortal } from "@/server/access";
import { getCustomerProfile } from "@/server/customers";
import { formatPhone } from "@/server/phone";
import { Logo } from "@/components/ui/Logo";
import { Sheet, Rows, Row } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { logoutAction } from "../actions";

export const metadata = { title: "حسابي" };

export default async function AccountPage() {
  const user = await requirePortal("customer");
  const p = (await getCustomerProfile(user.id))!;
  return (
    <main className="flex-1">
      <header className="px-6 py-5 flex items-center justify-between max-w-3xl mx-auto">
        <Logo />
        <form action={logoutAction}><Button variant="ghost" size="sm">تسجيل الخروج</Button></form>
      </header>
      <div className="max-w-3xl mx-auto px-6 pb-20">
        <h1 className="t-title mt-6">مرحباً، {p.fullName.split(" ")[0]}</h1>
        <p className="t-body text-thread mt-1">حسابك جاهز. المتاجر والطلبات والمقاسات تصل في المرحلة القادمة.</p>
        <Sheet className="mt-8">
          <h2 className="t-head mb-2">معلومات الحساب</h2>
          <Rows>
            <Row label="رقم العميل"><span dir="ltr">{p.customerNo}</span></Row>
            <Row label="الاسم">{p.fullName}</Row>
            <Row label="الجوال"><span dir="ltr">{formatPhone(p.phone)}</span></Row>
            <Row label="البريد">{p.email ?? "—"}</Row>
          </Rows>
        </Sheet>
      </div>
    </main>
  );
}
