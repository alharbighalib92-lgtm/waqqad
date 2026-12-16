import { pool } from "@/db/client";
import type { AccountStatus } from "@/components/ui/StatusBadge";

export type ApplicantOverview = {
  kind: "partner" | "mufassal";
  id: string;
  displayName: string;
  status: AccountStatus;
  statusReason: string | null;
  createdAt: Date;
  history: { from: AccountStatus | null; to: AccountStatus; reason: string | null; at: Date }[];
  documents: { id: string; docType: string; originalName: string; expiresOn: string | null; createdAt: Date }[];
};

/** What an applicant may see about their own account: status, reason, history, their documents. */
export async function getApplicantOverview(kind: "partner" | "mufassal", userId: string): Promise<ApplicantOverview | null> {
  const acc =
    kind === "partner"
      ? await pool.query("select id, trade_name as name, status, status_reason, created_at from partners where owner_user_id = $1", [userId])
      : await pool.query(
          "select m.id, u.full_name as name, m.status, m.status_reason, m.created_at from mufassals m join users u on u.id = m.user_id where m.user_id = $1",
          [userId],
        );
  const a = acc.rows[0];
  if (!a) return null;
  const h = await pool.query(
    "select from_status, to_status, reason, at from status_history where account_kind = $1 and account_id = $2 order by at, id",
    [kind, a.id],
  );
  const d = await pool.query(
    "select id, doc_type, original_name, to_char(expires_on, 'YYYY-MM-DD') as expires_on, created_at from documents where owner_kind = $1 and owner_id = $2 and superseded_at is null order by created_at",
    [kind, a.id],
  );
  return {
    kind,
    id: a.id,
    displayName: a.name,
    status: a.status,
    statusReason: a.status_reason,
    createdAt: a.created_at,
    history: h.rows.map((x) => ({ from: x.from_status, to: x.to_status, reason: x.reason, at: x.at })),
    documents: d.rows.map((x) => ({ id: x.id, docType: x.doc_type, originalName: x.original_name, expiresOn: x.expires_on, createdAt: x.created_at })),
  };
}

export const DOC_LABELS: Record<string, string> = {
  cr: "السجل التجاري",
  iban_certificate: "شهادة الآيبان",
  ownership: "إثبات الملكية أو التفويض",
  national_id: "الهوية الوطنية أو الإقامة",
  freelance: "وثيقة العمل الحر",
  photo: "الصورة الشخصية",
};
