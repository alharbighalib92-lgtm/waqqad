import { pool } from "@/db/client";
import { can } from "./access-core";
import { maskIban } from "./validation";
import type { AccountStatus } from "@/components/ui/StatusBadge";
import type { AccountKind } from "./accounts";

const STATUSES: AccountStatus[] = ["pending", "under_review", "documents_required", "approved", "rejected", "suspended"];

export async function overviewCounts() {
  const count = async (table: string) => {
    const r = await pool.query(`select status, count(*)::int n from ${table} group by status`);
    const m = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<AccountStatus, number>;
    for (const x of r.rows) m[x.status as AccountStatus] = x.n;
    return m;
  };
  const customers = (await pool.query("select count(*)::int n from users where kind = 'customer'")).rows[0].n as number;
  const flagged = (await pool.query(
    "select (select count(*) from partners where iban_flagged and status in ('pending','under_review','documents_required')) + (select count(*) from mufassals where iban_flagged and status in ('pending','under_review','documents_required')) as n",
  )).rows[0].n;
  const expiringSoon = (await pool.query(
    "select (select count(*) from partners where status='approved' and cr_expiry <= current_date + 30) + (select count(*) from mufassals where status='approved' and freelance_doc_expiry <= current_date + 30) as n",
  )).rows[0].n;
  return { customers, partners: await count("partners"), mufassals: await count("mufassals"), flaggedIbans: Number(flagged), expiringSoon: Number(expiringSoon) };
}

export type ApplicationRow = {
  kind: AccountKind;
  id: string;
  name: string;
  city: string;
  status: AccountStatus;
  ibanFlagged: boolean;
  expiry: string;
  createdAt: Date;
};

/** The verification queue. Empty for anyone without verification.review (checked here, not only in the page). */
export async function listApplications(
  f: { kind?: AccountKind; status?: AccountStatus; flagged?: boolean; q?: string },
  viewerId: string,
): Promise<ApplicationRow[]> {
  if (!(await can(viewerId, "verification.review"))) return [];
  const q = f.q?.trim() ? `%${f.q.trim()}%` : null;
  const parts: string[] = [];
  if (!f.kind || f.kind === "partner")
    parts.push(`select 'partner' as kind, id, trade_name as name, city, status, iban_flagged, to_char(cr_expiry,'YYYY-MM-DD') as expiry, created_at,
                       cr_number as ident from partners`);
  if (!f.kind || f.kind === "mufassal")
    parts.push(`select 'mufassal', m.id, u.full_name, m.city, m.status, m.iban_flagged, to_char(m.freelance_doc_expiry,'YYYY-MM-DD'), m.created_at,
                       m.national_id from mufassals m join users u on u.id = m.user_id`);
  const r = await pool.query(
    `select * from (${parts.join(" union all ")}) a
      where ($1::account_status is null or status = $1) and ($2::boolean is null or iban_flagged = $2)
        and ($3::text is null or name ilike $3 or ident like $3)
      order by case status when 'pending' then 0 when 'under_review' then 1 when 'documents_required' then 2 else 3 end, created_at desc
      limit 300`,
    [f.status ?? null, f.flagged ? true : null, q],
  );
  return r.rows.map((x) => ({
    kind: x.kind,
    id: x.id,
    name: x.name,
    city: x.city,
    status: x.status,
    ibanFlagged: x.iban_flagged,
    expiry: x.expiry,
    createdAt: x.created_at,
  }));
}

export type ApplicationDetail = {
  kind: AccountKind;
  id: string;
  status: AccountStatus;
  statusReason: string | null;
  ibanFlagged: boolean;
  iban: string;
  ibanSharedWith: string[];
  fields: { label: string; value: string }[];
  contact: { name: string; phone: string; email: string | null };
  documents: { id: string; docType: string; originalName: string; expiresOn: string | null; supersededAt: Date | null; createdAt: Date }[];
  history: { from: AccountStatus | null; to: AccountStatus; reason: string | null; actor: string | null; at: Date }[];
};

export async function getApplicationDetail(kind: AccountKind, id: string, viewerId: string): Promise<ApplicationDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id) || !(await can(viewerId, "verification.review"))) return null;
  const fullIban = await can(viewerId, "finance.view_full_iban");
  let row;
  let fields: { label: string; value: string }[];
  if (kind === "partner") {
    row = (await pool.query(
      `select p.*, to_char(p.cr_expiry,'YYYY-MM-DD') as cr_exp, u.full_name, u.phone, u.email from partners p join users u on u.id = p.owner_user_id where p.id = $1`,
      [id],
    )).rows[0];
    if (!row) return null;
    fields = [
      { label: "الاسم التجاري", value: row.trade_name },
      { label: "صاحب المنشأة", value: row.owner_name },
      { label: "السجل التجاري", value: row.cr_number },
      { label: "انتهاء السجل", value: row.cr_exp },
      { label: "الرقم الموحد", value: row.unified_number ?? "—" },
      { label: "العنوان الوطني", value: row.national_address },
      { label: "المدينة", value: row.city },
      { label: "البنك", value: row.bank_name },
      { label: "نبذة", value: row.store_description },
    ];
  } else {
    row = (await pool.query(
      `select m.*, to_char(m.freelance_doc_expiry,'YYYY-MM-DD') as fl_exp, u.full_name, u.phone, u.email from mufassals m join users u on u.id = m.user_id where m.id = $1`,
      [id],
    )).rows[0];
    if (!row) return null;
    fields = [
      { label: "الاسم", value: row.full_name },
      { label: "الهوية / الإقامة", value: row.national_id },
      { label: "رقم وثيقة العمل الحر", value: row.freelance_doc_number },
      { label: "انتهاء الوثيقة", value: row.fl_exp },
      { label: "المنطقة", value: row.region },
      { label: "المدينة", value: row.city },
      { label: "العنوان", value: row.address },
      { label: "البنك", value: row.bank_name },
    ];
  }
  const shared = await pool.query(
    "select trade_name as name from partners where iban = $1 and id <> $2 union all select u.full_name from mufassals m join users u on u.id = m.user_id where m.iban = $1 and m.id <> $2",
    [row.iban, id],
  );
  const docs = await pool.query(
    "select id, doc_type, original_name, to_char(expires_on,'YYYY-MM-DD') as expires_on, superseded_at, created_at from documents where owner_kind = $1 and owner_id = $2 order by superseded_at nulls first, created_at desc",
    [kind, id],
  );
  const hist = await pool.query(
    "select h.from_status, h.to_status, h.reason, h.at, u.full_name from status_history h left join users u on u.id = h.actor_user_id where h.account_kind = $1 and h.account_id = $2 order by h.at, h.id",
    [kind, id],
  );
  return {
    kind,
    id,
    status: row.status,
    statusReason: row.status_reason,
    ibanFlagged: row.iban_flagged,
    iban: fullIban ? row.iban : maskIban(row.iban),
    ibanSharedWith: shared.rows.map((x) => x.name),
    fields,
    contact: { name: row.full_name, phone: row.phone, email: row.email },
    documents: docs.rows.map((x) => ({ id: x.id, docType: x.doc_type, originalName: x.original_name, expiresOn: x.expires_on, supersededAt: x.superseded_at, createdAt: x.created_at })),
    history: hist.rows.map((x) => ({ from: x.from_status, to: x.to_status, reason: x.reason, actor: x.full_name, at: x.at })),
  };
}

export async function listAudit(f: { q?: string; action?: string }, viewerId: string) {
  if (!(await can(viewerId, "audit.view"))) return [];
  const q = f.q?.trim() ? `%${f.q.trim()}%` : null;
  const r = await pool.query(
    `select a.id, a.action, a.entity, a.entity_id, a.meta, a.at, u.full_name
       from audit_logs a left join users u on u.id = a.actor_user_id
      where ($1::text is null or a.action like $1 || '%') and ($2::text is null or u.full_name ilike $2 or a.entity_id ilike $2)
      order by a.id desc limit 300`,
    [f.action || null, q],
  );
  return r.rows.map((x) => ({ id: x.id as number, action: x.action as string, entity: x.entity as string, entityId: x.entity_id as string | null, meta: x.meta, at: x.at as Date, actor: (x.full_name as string | null) ?? "النظام" }));
}
