import { requirePortal } from "@/server/access";
import { permissionsOf } from "@/server/access-core";
import { overviewCounts } from "@/server/admin";
import { Logo } from "@/components/ui/Logo";
import { Button } from "@/components/ui/Button";
import { ownerLogoutAction } from "../actions";
import { OwnerNav } from "./OwnerNav";

export default async function OwnerConsoleLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePortal("owner");
  const perms = await permissionsOf(user.id);
  const counts = await overviewCounts();
  const queue = counts.partners.pending + counts.partners.under_review + counts.mufassals.pending + counts.mufassals.under_review;
  const items = [
    { href: "/owner", label: "نظرة عامة" },
    ...(perms.includes("verification.review") ? [{ href: "/owner/applications", label: "طلبات التسجيل", badge: queue }] : []),
    ...(perms.includes("staff.manage") ? [{ href: "/owner/staff", label: "الموظفون والصلاحيات" }] : []),
    ...(perms.includes("settings.finance") || perms.includes("settings.operations") ? [{ href: "/owner/settings", label: "الإعدادات" }] : []),
    ...(perms.includes("audit.view") ? [{ href: "/owner/audit", label: "سجل العمليات" }] : []),
  ];
  return (
    <div className="flex-1 flex flex-col">
      <header className="sticky top-0 z-20 bg-paper/85 backdrop-blur-xl border-b border-seam">
        <div className="max-w-[1320px] mx-auto px-6 h-16 flex items-center justify-between">
          <Logo href="/owner" sub="الإدارة" />
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline t-small">{user.fullName} · {user.kind === "owner" ? "المالك" : "موظف"}</span>
            <form action={ownerLogoutAction}><Button variant="ghost" size="sm">خروج</Button></form>
          </div>
        </div>
      </header>
      <div className="max-w-[1320px] w-full mx-auto px-6 lg:grid lg:grid-cols-[240px_1fr] lg:gap-10">
        <aside className="py-4 lg:py-8 lg:sticky lg:top-16 lg:self-start border-b border-seam lg:border-0">
          <OwnerNav items={items} />
        </aside>
        <main className="py-8 pb-24 min-w-0">{children}</main>
      </div>
    </div>
  );
}
