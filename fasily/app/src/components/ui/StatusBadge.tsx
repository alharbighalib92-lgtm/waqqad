export type AccountStatus = "pending" | "under_review" | "documents_required" | "approved" | "rejected" | "suspended";

export const STATUS_LABEL: Record<AccountStatus, string> = {
  pending: "تحت المراجعة",
  under_review: "جاري التحقق",
  documents_required: "يحتاج مستندات",
  approved: "معتمد",
  rejected: "مرفوض",
  suspended: "موقوف",
};

const STYLE: Record<AccountStatus, string> = {
  pending: "border border-ink text-ink",
  under_review: "border border-dashed border-ink text-ink",
  documents_required: "bg-ink text-paper",
  approved: "bg-ok text-paper",
  rejected: "bg-alert text-paper",
  suspended: "border border-alert text-alert",
};

export function StatusBadge({ status }: { status: AccountStatus }) {
  return (
    <span className={`inline-flex items-center h-7 px-3 rounded-full text-[0.8125rem] font-semibold whitespace-nowrap ${STYLE[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}
