import { requirePermission } from "@/server/access";
import { listAudit } from "@/server/admin";

export const metadata = { title: "سجل العمليات" };

const fmt = (d: Date) => new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "medium", timeZone: "Asia/Riyadh" }).format(d);

const ACTION_LABELS: Record<string, string> = {
  "partner.apply": "تقديم طلب متجر",
  "mufassal.apply": "تقديم طلب مفصّل",
  "account.under_review": "بدء التحقق",
  "account.approved": "اعتماد حساب",
  "account.rejected": "رفض حساب",
  "account.documents_required": "طلب مستندات",
  "account.suspended": "إيقاف حساب",
  "document.open": "فتح مستند",
  "document.upload": "رفع مستند",
  "settings.update": "تعديل إعداد",
  "staff.create": "إضافة موظف",
  "staff.permissions": "تعديل صلاحيات",
  "staff.disable": "إيقاف موظف",
  "staff.enable": "تفعيل موظف",
  "customer.register": "تسجيل عميل",
  "owner.create": "إنشاء حساب المالك",
};

const FILTERS = [
  { v: "", label: "الكل" },
  { v: "account.", label: "الحسابات" },
  { v: "document.", label: "المستندات" },
  { v: "settings.", label: "الإعدادات" },
  { v: "staff.", label: "الموظفون" },
];

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ q?: string; action?: string }> }) {
  const user = await requirePermission("audit.view");
  const sp = await searchParams;
  const rows = await listAudit({ q: sp.q, action: sp.action }, user.id);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="t-title">سجل العمليات</h1>
        <p className="t-body text-thread mt-1">سجل لا يُعدَّل ولا يُحذف. يعرض آخر 300 عملية حسب التصفية.</p>
      </div>
      <form className="flex flex-wrap gap-2 items-center">
        <select name="action" defaultValue={sp.action ?? ""} className="h-11 rounded-full bg-linen px-4 outline-none">
          {FILTERS.map((f) => <option key={f.v} value={f.v}>{f.label}</option>)}
        </select>
        <input name="q" defaultValue={sp.q} placeholder="اسم المنفّذ أو معرّف السجل" className="h-11 flex-1 min-w-56 rounded-full bg-linen px-5 outline-none border border-transparent focus:border-ink focus:bg-paper" />
        <button className="h-11 px-5 rounded-full bg-ink text-paper font-semibold">بحث</button>
      </form>
      {rows.length === 0 ? (
        <p className="t-small">لا توجد عمليات بهذه التصفية.</p>
      ) : (
        <ol className="relative">
          {rows.map((r) => (
            <li key={r.id} className="grid grid-cols-[auto_1fr] gap-4 py-3 border-b border-seam">
              <span className="t-small tabular-nums w-40 hidden sm:block">{fmt(r.at)}</span>
              <div className="min-w-0">
                <p><span className="font-semibold">{ACTION_LABELS[r.action] ?? r.action}</span> <span className="text-thread">— {r.actor}</span></p>
                <p className="t-small truncate" dir="auto">
                  <span className="sm:hidden">{fmt(r.at)} · </span>
                  {r.entity}{r.entityId ? ` ${r.entityId.slice(0, 8)}` : ""}
                  {r.meta && Object.keys(r.meta).length ? ` · ${summarise(r.meta)}` : ""}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Meta is shown as key=value pairs; it never holds passwords, OTPs or full IBANs (audit callers mask them). */
function summarise(meta: Record<string, unknown>): string {
  return Object.entries(meta)
    .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
    .join("، ")
    .slice(0, 220);
}
