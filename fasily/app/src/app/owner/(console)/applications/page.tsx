import Link from "next/link";
import { requirePermission } from "@/server/access";
import { listApplications } from "@/server/admin";
import { StatusBadge, STATUS_LABEL, type AccountStatus } from "@/components/ui/StatusBadge";
import type { AccountKind } from "@/server/accounts";

export const metadata = { title: "طلبات التسجيل" };

const fmt = (d: Date) => new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeZone: "Asia/Riyadh" }).format(d);

export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePermission("verification.review");
  const sp = await searchParams;
  const kind = sp.kind === "partner" || sp.kind === "mufassal" ? (sp.kind as AccountKind) : undefined;
  const status = sp.status && sp.status in STATUS_LABEL ? (sp.status as AccountStatus) : undefined;
  const rows = await listApplications({ kind, status, flagged: sp.flagged === "1", q: sp.q }, user.id);
  const link = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ kind, status, q: sp.q, flagged: sp.flagged, ...over }).filter(([, v]) => v) as [string, string][]);
    return `/owner/applications${p.size ? "?" + p : ""}`;
  };
  return (
    <div className="space-y-6">
      <div>
        <h1 className="t-title">طلبات التسجيل</h1>
        <p className="t-body text-thread mt-1">المتاجر والمفصّلون. لا يعمل أحد في المنصة قبل اعتماده هنا.</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Chip href={link({ kind: undefined })} on={!kind}>الكل</Chip>
        <Chip href={link({ kind: "partner" })} on={kind === "partner"}>المتاجر</Chip>
        <Chip href={link({ kind: "mufassal" })} on={kind === "mufassal"}>المفصّلون</Chip>
        <span className="w-px h-6 bg-seam mx-1" />
        <Chip href={link({ status: undefined })} on={!status}>كل الحالات</Chip>
        {(Object.keys(STATUS_LABEL) as AccountStatus[]).map((s) => (
          <Chip key={s} href={link({ status: s })} on={status === s}>{STATUS_LABEL[s]}</Chip>
        ))}
        <Chip href={link({ flagged: sp.flagged === "1" ? undefined : "1" })} on={sp.flagged === "1"}>آيبان مكرر</Chip>
      </div>

      <form className="max-w-md">
        {kind ? <input type="hidden" name="kind" value={kind} /> : null}
        {status ? <input type="hidden" name="status" value={status} /> : null}
        <input name="q" defaultValue={sp.q} placeholder="ابحث بالاسم أو السجل أو الهوية" className="w-full h-11 rounded-full bg-linen px-5 outline-none border border-transparent focus:border-ink focus:bg-paper" />
      </form>

      {rows.length === 0 ? (
        <div className="rounded-[var(--radius-sheet)] border border-dashed border-seam p-10 text-center">
          <p className="t-head">لا توجد طلبات بهذه التصفية</p>
          <p className="t-small mt-1">جرّب تصفية أخرى أو امسح البحث.</p>
        </div>
      ) : (
        <div className="rounded-[var(--radius-sheet)] border border-seam overflow-hidden">
          <table className="w-full text-start">
            <thead className="bg-linen text-thread text-sm">
              <tr>
                <th className="text-start font-medium px-5 py-3">الاسم</th>
                <th className="text-start font-medium px-5 py-3 hidden md:table-cell">النوع</th>
                <th className="text-start font-medium px-5 py-3 hidden md:table-cell">المدينة</th>
                <th className="text-start font-medium px-5 py-3 hidden lg:table-cell">انتهاء الوثيقة</th>
                <th className="text-start font-medium px-5 py-3 hidden sm:table-cell">التقديم</th>
                <th className="text-start font-medium px-5 py-3">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-seam">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-linen/60">
                  <td className="px-5 py-4">
                    <Link href={`/owner/applications/${r.kind}/${r.id}`} className="font-semibold hover:underline underline-offset-4">{r.name}</Link>
                    {r.ibanFlagged ? <span className="ms-2 text-xs font-semibold text-alert">آيبان مكرر</span> : null}
                  </td>
                  <td className="px-5 py-4 hidden md:table-cell text-thread">{r.kind === "partner" ? "متجر" : "مفصّل"}</td>
                  <td className="px-5 py-4 hidden md:table-cell text-thread">{r.city}</td>
                  <td className="px-5 py-4 hidden lg:table-cell text-thread tabular-nums" dir="ltr">{r.expiry}</td>
                  <td className="px-5 py-4 hidden sm:table-cell text-thread">{fmt(r.createdAt)}</td>
                  <td className="px-5 py-4"><StatusBadge status={r.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Chip({ href, on, children }: { href: string; on: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} className={`h-9 px-4 rounded-full inline-flex items-center text-sm transition-colors ${on ? "bg-ink text-paper font-semibold" : "bg-linen hover:bg-[#e8e8ea]"}`}>
      {children}
    </Link>
  );
}
