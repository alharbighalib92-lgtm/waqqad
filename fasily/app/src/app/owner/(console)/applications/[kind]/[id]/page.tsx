import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/server/access";
import { can } from "@/server/access-core";
import { getApplicationDetail } from "@/server/admin";
import { ALLOWED_TRANSITIONS } from "@/server/accounts";
import { DOC_LABELS } from "@/server/applicants";
import { formatPhone } from "@/server/phone";
import { StatusBadge, STATUS_LABEL } from "@/components/ui/StatusBadge";
import { Sheet, Rows, Row } from "@/components/ui/Sheet";
import { SeamTimeline } from "@/components/ui/Seam";
import { Notice } from "@/components/ui/Notice";
import { Decision } from "./Decision";

const fmt = (d: Date) => new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" }).format(d);

const ACTION: Record<string, { label: string; tone: "primary" | "secondary" | "danger"; needsReason: boolean }> = {
  under_review: { label: "بدء التحقق", tone: "primary", needsReason: false },
  approved: { label: "اعتماد", tone: "primary", needsReason: false },
  documents_required: { label: "طلب مستندات", tone: "secondary", needsReason: true },
  rejected: { label: "رفض", tone: "danger", needsReason: true },
  suspended: { label: "إيقاف الحساب", tone: "danger", needsReason: true },
};

export default async function ApplicationDetailPage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  const user = await requirePermission("verification.review");
  const { kind, id } = await params;
  if (kind !== "partner" && kind !== "mufassal") notFound();
  const d = await getApplicationDetail(kind, id, user.id);
  if (!d) notFound();

  const options = [];
  for (const rule of ALLOWED_TRANSITIONS[d.status]) {
    if (!(await can(user.id, rule.permission))) continue;
    const a = rule.to === "approved" && d.status === "suspended" ? { label: "إعادة التفعيل", tone: "primary" as const, needsReason: false } : ACTION[rule.to];
    options.push({ to: rule.to, ...a });
  }
  const current = d.documents.filter((x) => !x.supersededAt);
  const old = d.documents.filter((x) => x.supersededAt);

  return (
    <div className="space-y-8">
      <div>
        <Link href="/owner/applications" className="t-small hover:text-ink">طلبات التسجيل</Link>
        <div className="flex flex-wrap items-center gap-3 mt-2">
          <h1 className="t-title">{d.fields[0].value}</h1>
          <StatusBadge status={d.status} />
          <span className="t-small">{kind === "partner" ? "متجر" : "مفصّل"}</span>
        </div>
      </div>
      {d.statusReason ? <Notice>آخر سبب مسجّل: {d.statusReason}</Notice> : null}
      {d.ibanFlagged || d.ibanSharedWith.length ? (
        <Notice tone="error">
          الآيبان نفسه مسجّل أيضاً لدى: {d.ibanSharedWith.join("، ") || "حساب آخر"}. تأكد من سبب التطابق (فروع المنشأة نفسها مثلاً) قبل الاعتماد.
        </Notice>
      ) : null}

      <div className="grid xl:grid-cols-[1fr_380px] gap-6 items-start">
        <div className="space-y-6">
          <Sheet>
            <h2 className="t-head mb-2">البيانات</h2>
            <Rows>
              {d.fields.map((f) => <Row key={f.label} label={f.label}>{f.value}</Row>)}
              <Row label="الآيبان"><span dir="ltr" className="tabular-nums">{d.iban}</span></Row>
              <Row label="جوال التواصل"><span dir="ltr">{formatPhone(d.contact.phone)}</span></Row>
              <Row label="البريد"><span dir="ltr">{d.contact.email ?? "—"}</span></Row>
            </Rows>
          </Sheet>
          <Sheet>
            <h2 className="t-head mb-1">المستندات</h2>
            <p className="t-small mb-3">كل فتح لمستند يُسجَّل باسمك. رفع صورة المستند لا يكفي وحده: طابق البيانات مع المصدر الرسمي.</p>
            <ul className="divide-y divide-seam">
              {current.map((doc) => (
                <li key={doc.id} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <p className="font-medium">{DOC_LABELS[doc.docType] ?? doc.docType}</p>
                    <p className="t-small">{doc.expiresOn ? `ينتهي ${doc.expiresOn} · ` : ""}رُفع {fmt(doc.createdAt)}</p>
                  </div>
                  <a href={`/api/files/${doc.id}`} target="_blank" rel="noopener" className="h-9 px-4 rounded-full bg-ink text-paper text-sm font-semibold inline-flex items-center">فتح</a>
                </li>
              ))}
            </ul>
            {old.length ? (
              <details className="mt-3">
                <summary className="t-small cursor-pointer">نسخ سابقة ({old.length})</summary>
                <ul className="mt-2 space-y-1">
                  {old.map((doc) => (
                    <li key={doc.id} className="t-small flex justify-between">
                      <span>{DOC_LABELS[doc.docType] ?? doc.docType} · {fmt(doc.createdAt)}</span>
                      <a href={`/api/files/${doc.id}`} target="_blank" rel="noopener" className="underline">فتح</a>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </Sheet>
        </div>
        <div className="space-y-6 xl:sticky xl:top-24">
          <section className="rounded-[var(--radius-sheet)] border-2 border-ink p-6">
            <h2 className="t-head mb-4">القرار</h2>
            <Decision kind={kind} id={id} options={options} />
          </section>
          <Sheet>
            <h2 className="t-head mb-5">السجل</h2>
            <SeamTimeline
              items={d.history.map((h) => ({ title: STATUS_LABEL[h.to], body: [h.actor ?? "النظام", h.reason].filter(Boolean).join(" — "), at: fmt(h.at) }))}
            />
          </Sheet>
        </div>
      </div>
    </div>
  );
}
