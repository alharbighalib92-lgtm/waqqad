import Link from "next/link";
import { requirePortal } from "@/server/access";
import { permissionsOf } from "@/server/access-core";
import { overviewCounts } from "@/server/admin";
import { STATUS_LABEL, type AccountStatus } from "@/components/ui/StatusBadge";

export const metadata = { title: "نظرة عامة" };

export default async function OwnerOverview() {
  const user = await requirePortal("owner");
  const perms = await permissionsOf(user.id);
  if (perms.length === 0) {
    return (
      <div className="max-w-xl">
        <h1 className="t-title">أهلاً {user.fullName.split(" ")[0]}</h1>
        <p className="t-body text-thread mt-3">لم يمنحك المالك أي صلاحية بعد. تظهر الأقسام هنا بمجرد منحك صلاحيات.</p>
      </div>
    );
  }
  const c = await overviewCounts();
  const queue = (k: "partners" | "mufassals") => c[k].pending + c[k].under_review;
  return (
    <div className="space-y-10">
      <div>
        <h1 className="t-title">نظرة عامة</h1>
        <p className="t-body text-thread mt-1">ما يحتاج قرارك اليوم أولاً، ثم حالة المنصة.</p>
      </div>

      <section className="grid sm:grid-cols-3 gap-4">
        <Attention href="/owner/applications?status=pending" n={queue("partners") + queue("mufassals")} label="طلبات بانتظار المراجعة" strong />
        <Attention href="/owner/applications?flagged=1" n={c.flaggedIbans} label="آيبان مكرر يحتاج انتباهاً" />
        <Attention href="/owner/applications?status=approved" n={c.expiringSoon} label="وثائق تنتهي خلال 30 يوماً" />
      </section>

      <section className="grid lg:grid-cols-3 gap-4">
        <Totals title="المتاجر" counts={c.partners} />
        <Totals title="المفصّلون" counts={c.mufassals} />
        <div className="rounded-[var(--radius-sheet)] bg-linen p-6">
          <p className="t-small">العملاء المسجّلون</p>
          <p className="font-[family-name:var(--font-display)] text-5xl font-bold mt-3">{c.customers}</p>
          <p className="t-small mt-4">الطلبات والإيرادات تظهر هنا عند تشغيل الطلبات والدفع.</p>
        </div>
      </section>
    </div>
  );
}

function Attention({ href, n, label, strong }: { href: string; n: number; label: string; strong?: boolean }) {
  return (
    <Link href={href} className={`rounded-[var(--radius-sheet)] p-6 transition-colors ${strong && n > 0 ? "bg-ink text-paper hover:bg-[#1c1c1c]" : "bg-linen hover:bg-[#ececee]"}`}>
      <p className="font-[family-name:var(--font-display)] text-5xl font-bold">{n}</p>
      <p className={`mt-2 ${strong && n > 0 ? "text-paper/75" : "text-thread"}`}>{label}</p>
    </Link>
  );
}

function Totals({ title, counts }: { title: string; counts: Record<AccountStatus, number> }) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return (
    <div className="rounded-[var(--radius-sheet)] border border-seam p-6">
      <div className="flex items-baseline justify-between">
        <p className="t-head">{title}</p>
        <p className="t-small">{total} إجمالاً</p>
      </div>
      <dl className="mt-4 divide-y divide-seam">
        {(Object.keys(counts) as AccountStatus[]).map((s) => (
          <div key={s} className="flex justify-between py-2">
            <dt className="text-thread">{STATUS_LABEL[s]}</dt>
            <dd className="font-semibold tabular-nums">{counts[s]}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
