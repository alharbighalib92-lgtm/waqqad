import { pool } from "@/db/client";
import { audit } from "./audit";
import { withTx } from "./tx";
import { can, type Permission } from "./access-core";
import { checkUpload, saveDocument, type UploadedFile } from "./files";
import { isNotExpired, riyadhDate } from "./validation";
import type { AccountStatus } from "@/components/ui/StatusBadge";

export type AccountKind = "partner" | "mufassal";

/** Exactly the transitions in spec §5. The automatic ones (upload, expiry) are not in this manual table. */
export const ALLOWED_TRANSITIONS: Record<AccountStatus, { to: AccountStatus; permission: Permission }[]> = {
  pending: [{ to: "under_review", permission: "verification.review" }],
  under_review: [
    { to: "approved", permission: "verification.review" },
    { to: "rejected", permission: "verification.review" },
    { to: "documents_required", permission: "verification.review" },
  ],
  documents_required: [{ to: "under_review", permission: "verification.review" }],
  approved: [{ to: "suspended", permission: "accounts.suspend" }],
  suspended: [{ to: "approved", permission: "accounts.suspend" }],
  rejected: [],
};

const NEEDS_REASON: AccountStatus[] = ["rejected", "suspended", "documents_required"];
const TABLE: Record<AccountKind, string> = { partner: "partners", mufassal: "mufassals" };

export type TransitionResult = { ok: true } | { ok: false; reason: "not_found" | "not_allowed" | "reason_required" | "forbidden" | "conflict" };

export async function transition(input: {
  kind: AccountKind;
  id: string;
  to: AccountStatus;
  actorUserId: string;
  reason?: string;
}): Promise<TransitionResult> {
  const reason = input.reason?.trim() || null;
  const cur = await pool.query(`select status from ${TABLE[input.kind]} where id = $1`, [input.id]);
  if (!cur.rows[0]) return { ok: false, reason: "not_found" };
  const from = cur.rows[0].status as AccountStatus;
  const rule = ALLOWED_TRANSITIONS[from].find((r) => r.to === input.to);
  if (!rule) return { ok: false, reason: "not_allowed" };
  if (!(await can(input.actorUserId, rule.permission))) return { ok: false, reason: "forbidden" };
  if (NEEDS_REASON.includes(input.to) && !reason) return { ok: false, reason: "reason_required" };

  return withTx(async (c) => {
    // Guarded on the status we read: a concurrent decision makes this update touch no row.
    const u = await c.query(
      `update ${TABLE[input.kind]} set status = $1, status_reason = $2 where id = $3 and status = $4`,
      [input.to, reason, input.id, from],
    );
    if (u.rowCount !== 1) return { ok: false as const, reason: "conflict" as const };
    await c.query(
      "insert into status_history (account_kind, account_id, from_status, to_status, reason, actor_user_id) values ($1,$2,$3,$4,$5,$6)",
      [input.kind, input.id, from, input.to, reason, input.actorUserId],
    );
    await audit(
      { actorUserId: input.actorUserId, action: `account.${input.to}`, entity: input.kind, entityId: input.id, meta: { from, reason } },
      c,
    );
    if (input.to === "suspended") {
      const owner = await c.query(
        input.kind === "partner" ? "select owner_user_id as uid from partners where id = $1" : "select user_id as uid from mufassals where id = $1",
        [input.id],
      );
      await c.query("update sessions set revoked_at = now() where user_id = $1 and revoked_at is null and portal <> 'customer'", [owner.rows[0].uid]);
    }
    return { ok: true as const };
  });
}

const EXPIRING_DOC: Record<AccountKind, { docType: string; column: string }> = {
  partner: { docType: "cr", column: "cr_expiry" },
  mufassal: { docType: "freelance", column: "freelance_doc_expiry" },
};

/**
 * Applicant uploads a (replacement) document. The previous one of the same type is superseded.
 * If the account was waiting for documents it returns to review automatically (spec §5).
 */
export async function uploadRequestedDocument(input: {
  kind: AccountKind;
  userId: string;
  docType: string;
  file: UploadedFile;
  expiresOn?: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const allowed = input.kind === "partner" ? ["cr", "iban_certificate", "ownership"] : ["national_id", "freelance", "iban_certificate", "photo"];
  if (!allowed.includes(input.docType)) return { ok: false, error: "نوع المستند غير معروف." };
  const fileErr = checkUpload(input.file);
  if (fileErr) return { ok: false, error: fileErr };
  const exp = EXPIRING_DOC[input.kind];
  const needsExpiry = input.docType === exp.docType;
  if (needsExpiry && !isNotExpired(input.expiresOn ?? "")) return { ok: false, error: "تاريخ انتهاء الوثيقة منتهٍ أو غير صحيح." };

  const acc = await pool.query(
    input.kind === "partner" ? "select id, status from partners where owner_user_id = $1" : "select id, status from mufassals where user_id = $1",
    [input.userId],
  );
  const a = acc.rows[0];
  if (!a) return { ok: false, error: "الحساب غير موجود." };
  // An approved account's documents and expiry dates change only through review: the expiry job (or a reviewer)
  // moves it to documents_required first. Otherwise a store could push its CR expiry forward with any file.
  if (!["pending", "under_review", "documents_required"].includes(a.status)) return { ok: false, error: "لا يمكن تعديل المستندات في حالة الحساب الحالية." };

  await withTx(async (c) => {
    await c.query("update documents set superseded_at = now() where owner_kind = $1 and owner_id = $2 and doc_type = $3 and superseded_at is null", [
      input.kind,
      a.id,
      input.docType,
    ]);
    const docId = await saveDocument(
      { ownerKind: input.kind, ownerId: a.id, ownerUserId: input.userId, docType: input.docType, file: input.file, expiresOn: needsExpiry ? input.expiresOn : null, uploadedBy: input.userId },
      c,
    );
    if (needsExpiry) await c.query(`update ${TABLE[input.kind]} set ${exp.column} = $1 where id = $2`, [input.expiresOn, a.id]);
    await audit({ actorUserId: input.userId, action: "document.upload", entity: input.kind, entityId: a.id, meta: { docId, docType: input.docType } }, c);
    if (a.status === "documents_required") {
      const u = await c.query(`update ${TABLE[input.kind]} set status = 'under_review', status_reason = null where id = $1 and status = 'documents_required'`, [a.id]);
      if (u.rowCount === 1) {
        await c.query(
          "insert into status_history (account_kind, account_id, from_status, to_status, reason, actor_user_id) values ($1,$2,'documents_required','under_review',$3,$4)",
          [input.kind, a.id, "رُفع المستند المطلوب", input.userId],
        );
      }
    }
  });
  return { ok: true };
}

/** Daily job: approved accounts whose key document has expired stop working until renewed (spec §5, §6). */
export async function expireDocuments(today: Date = new Date()): Promise<number> {
  const day = riyadhDate(today);
  let moved = 0;
  for (const kind of ["partner", "mufassal"] as const) {
    const reason = kind === "partner" ? "انتهت صلاحية السجل التجاري" : "انتهت صلاحية وثيقة العمل الحر";
    const r = await pool.query(
      `update ${TABLE[kind]} set status = 'documents_required', status_reason = $2
        where status = 'approved' and ${EXPIRING_DOC[kind].column} <= $1::date returning id`,
      [day, reason],
    );
    for (const row of r.rows) {
      await pool.query(
        "insert into status_history (account_kind, account_id, from_status, to_status, reason, actor_user_id) values ($1,$2,'approved','documents_required',$3,null)",
        [kind, row.id, reason],
      );
      await audit({ actorUserId: null, action: "account.documents_required", entity: kind, entityId: row.id, meta: { reason, automatic: true } });
    }
    moved += r.rowCount ?? 0;
  }
  return moved;
}
