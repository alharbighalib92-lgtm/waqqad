import { StatusBadge, STATUS_LABEL } from "@/components/ui/StatusBadge";
import { Sheet } from "@/components/ui/Sheet";
import { SeamTimeline } from "@/components/ui/Seam";
import { Notice } from "@/components/ui/Notice";
import { DOC_LABELS, type ApplicantOverview } from "@/server/applicants";

const fmt = (d: Date) => new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" }).format(d);

const NEXT_STEP: Record<string, string> = {
  pending: "استلمنا طلبك. سيبدأ فريق التحقق مراجعته قريباً.",
  under_review: "يراجع فريق التحقق بياناتك ومستنداتك الآن.",
  documents_required: "نحتاج منك مستندات إضافية. ارفعها أدناه ليعود طلبك للمراجعة.",
  approved: "حسابك معتمد.",
  rejected: "لم يُعتمد طلبك. راجع السبب أدناه.",
  suspended: "حسابك موقوف حالياً. راجع السبب أو تواصل مع الدعم.",
};

export function ApplicantStatus({ o, approvedNote, children }: { o: ApplicantOverview; approvedNote: string; children?: React.ReactNode }) {
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="t-title">{o.displayName}</h1>
        <StatusBadge status={o.status} />
      </div>
      <p className="t-body text-thread -mt-4">{o.status === "approved" ? approvedNote : NEXT_STEP[o.status]}</p>
      {o.statusReason && ["rejected", "suspended", "documents_required"].includes(o.status) ? (
        <Notice tone={o.status === "documents_required" ? "info" : "error"}>
          <span className="font-semibold">السبب: </span>
          {o.statusReason}
        </Notice>
      ) : null}
      {children}
      <div className="grid md:grid-cols-2 gap-6">
        <Sheet>
          <h2 className="t-head mb-5">مسار الطلب</h2>
          <SeamTimeline
            items={o.history.map((h) => ({ title: STATUS_LABEL[h.to], body: h.reason ?? undefined, at: fmt(h.at) }))}
          />
        </Sheet>
        <Sheet>
          <h2 className="t-head mb-3">مستنداتك</h2>
          <ul className="divide-y divide-seam">
            {o.documents.map((d) => (
              <li key={d.id} className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="font-medium">{DOC_LABELS[d.docType] ?? d.docType}</p>
                  <p className="t-small">{d.expiresOn ? `تنتهي ${d.expiresOn}` : d.originalName}</p>
                </div>
                <a href={`/api/files/${d.id}?as=${o.kind}`} className="text-sm font-semibold underline underline-offset-4 shrink-0">عرض</a>
              </li>
            ))}
          </ul>
        </Sheet>
      </div>
    </div>
  );
}
