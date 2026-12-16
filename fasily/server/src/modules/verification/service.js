// Multi-stage verification for stores and Al-Mufassal.
//
// Each applicant gets one row per required check. Phone passes from OTP and email from
// the email link. Identity, commercial registration, freelance document, IBAN beneficiary
// and documents pass only when an official provider integration confirms them or when a
// staff member with verifications:review records the result with a note saying what was
// checked and where. Approval is refused until every check has passed, no document is
// expired and no risk flag is open.
import { conflict, forbidden, notFound, badRequest } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { STATUS_AR } from '../../services/notify.js';
import { withTransaction } from '../../db/pool.js';

export const REQUIRED_CHECKS = {
  store: ['phone', 'email', 'commercial_registration', 'iban', 'documents'],
  mufassal: ['phone', 'email', 'identity', 'freelance_document', 'iban', 'documents'],
};

// Which checks must be redone when an applicant changes a field.
export const FIELD_CHECKS = {
  cr_number: 'commercial_registration', cr_expiry: 'commercial_registration', unified_number: 'commercial_registration', trade_name: 'commercial_registration', owner_name: 'commercial_registration',
  national_id: 'identity',
  freelance_doc_number: 'freelance_document', freelance_doc_expiry: 'freelance_document',
  iban: 'iban', bank_name: 'iban',
  documents: 'documents',
};

// Allowed staff decisions from each status.
const DECISIONS = {
  pending: ['under_review', 'rejected', 'documents_required'],
  under_review: ['approved', 'rejected', 'documents_required'],
  documents_required: ['under_review', 'rejected'],
  approved: ['suspended', 'documents_required'],
  suspended: ['approved', 'rejected'],
  rejected: [],
};

export const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (days) => new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10);
const isoDate = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

export function createVerificationService({ db, config, notifier }) {
  const table = { store: 'stores', mufassal: 'mufassal_profiles' };
  const idCol = { store: 'id', mufassal: 'user_id' };

  async function loadSubject(c, type, id, lock = false) {
    const row = (await c.query(`SELECT * FROM ${table[type]} WHERE ${idCol[type]} = $1${lock ? ' FOR UPDATE' : ''}`, [id])).rows[0];
    if (!row) throw notFound(type === 'store' ? 'Store' : 'Al-Mufassal profile');
    return { ...row, owner_id: type === 'store' ? row.owner_user_id : row.user_id };
  }

  // Creates missing checks; marks phone/email from the account; resets checks whose
  // fields changed (changedChecks) back to pending.
  async function syncChecks(c, type, subjectId, owner, changedChecks = []) {
    for (const check of REQUIRED_CHECKS[type]) {
      await c.query(
        `INSERT INTO verification_checks (subject_type, subject_id, check_type) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [type, subjectId, check],
      );
    }
    if (changedChecks.length) {
      await c.query(
        `UPDATE verification_checks SET status = 'pending', method = NULL, note = NULL, checked_by = NULL, checked_at = NULL, evidence = '{}'
          WHERE subject_type = $1 AND subject_id = $2 AND check_type = ANY($3)`,
        [type, subjectId, [...new Set(changedChecks)]],
      );
    }
    await c.query(
      `UPDATE verification_checks SET status = 'passed', method = 'otp', checked_at = now(), evidence = $3
        WHERE subject_type = $1 AND subject_id = $2 AND check_type = 'phone' AND status <> 'passed'`,
      [type, subjectId, { phone_verified_at: owner.phone_verified_at }],
    );
    if (owner.email_verified_at) {
      await c.query(
        `UPDATE verification_checks SET status = 'passed', method = 'email_link', checked_at = now(), evidence = $3
          WHERE subject_type = $1 AND subject_id = $2 AND check_type = 'email' AND status <> 'passed'`,
        [type, subjectId, { email: owner.email }],
      );
    }
  }

  // Flags (does not silently accept) an IBAN already used by another active account.
  async function flagDuplicateIban(c, type, subjectId, ibanIndex) {
    const { rows } = await c.query(
      `SELECT 'store' AS t, id::text AS id FROM stores WHERE iban_index = $1 AND status <> 'rejected' AND NOT ($2 = 'store' AND id = $3)
       UNION ALL
       SELECT 'mufassal', user_id::text FROM mufassal_profiles WHERE iban_index = $1 AND status <> 'rejected' AND NOT ($2 = 'mufassal' AND user_id = $3)`,
      [ibanIndex, type, subjectId],
    );
    if (!rows.length) return false;
    const open = await c.query(
      `SELECT 1 FROM risk_flags WHERE subject_type = $1 AND subject_id = $2 AND kind = 'duplicate_iban' AND resolved_at IS NULL`,
      [type, subjectId],
    );
    if (!open.rowCount) {
      await c.query(
        `INSERT INTO risk_flags (subject_type, subject_id, kind, details) VALUES ($1, $2, 'duplicate_iban', $3)`,
        [type, subjectId, { also_used_by: rows }],
      );
    }
    return true;
  }

  async function checksOf(c, type, id) {
    return (await c.query(
      `SELECT id, check_type, status, method, note, checked_by, checked_at, evidence FROM verification_checks
        WHERE subject_type = $1 AND subject_id = $2 ORDER BY check_type`,
      [type, id],
    )).rows;
  }

  // Why the applicant cannot be approved right now (empty = can approve).
  async function approvalBlockers(c, type, subject) {
    const blockers = [];
    const checks = await checksOf(c, type, subject[idCol[type]]);
    for (const need of REQUIRED_CHECKS[type]) {
      const ch = checks.find((x) => x.check_type === need);
      if (!ch || ch.status !== 'passed') blockers.push(`check ${need} is ${ch?.status ?? 'missing'}`);
    }
    const expiry = type === 'store' ? subject.cr_expiry : subject.freelance_doc_expiry;
    if (!expiry) blockers.push('document expiry date missing');
    else if (isoDate(expiry) < addDays(config.DOCUMENT_MIN_VALID_DAYS)) blockers.push(`document expires on ${isoDate(expiry)}`);
    const flags = await c.query(`SELECT kind FROM risk_flags WHERE subject_type = $1 AND subject_id = $2 AND resolved_at IS NULL`, [type, subject[idCol[type]]]);
    for (const f of flags.rows) blockers.push(`open risk flag: ${f.kind}`);
    return blockers;
  }

  async function recordCheck(staff, checkId, { result, note, evidence = {} }, ip) {
    const c = db;
    const ch = (await c.query('SELECT * FROM verification_checks WHERE id = $1', [checkId])).rows[0];
    if (!ch) throw notFound('Verification check');
    if (['phone', 'email'].includes(ch.check_type)) throw badRequest('automatic_check', 'Phone and email are verified by the user, not by staff');
    const subject = await loadSubject(c, ch.subject_type, ch.subject_id);
    if (subject.owner_id === staff.id) throw forbidden('You cannot verify your own application');
    const updated = (await c.query(
      `UPDATE verification_checks SET status = $2, method = 'manual_review', note = $3, evidence = $4, checked_by = $5, checked_at = now()
        WHERE id = $1 RETURNING *`,
      [checkId, result, note, evidence, staff.id],
    )).rows[0];
    await audit(c, { actor: staff, action: `verification.${result}`, entityType: ch.subject_type, entityId: ch.subject_id, details: { check: ch.check_type, note }, ip });
    return updated;
  }

  async function decide(staff, type, subjectId, { status, reason }, ip) {
    return withTransaction(db, async (c) => {
      const s = await loadSubject(c, type, subjectId, true);
      if (s.owner_id === staff.id) throw forbidden('You cannot review your own application');
      if (!DECISIONS[s.status]?.includes(status)) throw conflict('invalid_transition', `Cannot move from ${s.status} to ${status}`);
      if (['rejected', 'documents_required', 'suspended'].includes(status) && !reason) throw badRequest('reason_required', 'A reason is required');
      if (status === 'approved') {
        const blockers = await approvalBlockers(c, type, s);
        if (blockers.length) throw Object.assign(conflict('not_verified', 'The application cannot be approved yet'), { details: { blockers } });
      }
      const extra = type === 'store' && status === 'approved' ? ', approved_by = $4, approved_at = now()' : '';
      await c.query(
        `UPDATE ${table[type]} SET status = $2, status_reason = $3, reviewed_by = $4, reviewed_at = now(), updated_at = now()${extra}
          WHERE ${idCol[type]} = $1`,
        [subjectId, status, reason ?? null, staff.id],
      );
      if (type === 'mufassal' && status !== 'approved') await c.query('UPDATE mufassal_profiles SET online = false WHERE user_id = $1', [subjectId]);
      await audit(c, { actor: staff, action: `${type}.${status}`, entityType: type, entityId: subjectId, details: { from: s.status, reason }, ip });
      notifier.notify(s.owner_id, 'application_status', { status, status_ar: STATUS_AR[status] }, { subject_type: type, status, reason: reason ?? '' });
      return { status, reason: reason ?? null };
    });
  }

  // Daily: approved stores / Al-Mufassal whose document expired lose access until renewed.
  async function expireDocuments() {
    const { rows: stores } = await db.query(
      `UPDATE stores SET status = 'documents_required', status_reason = 'commercial registration expired', updated_at = now()
        WHERE status = 'approved' AND cr_expiry < CURRENT_DATE RETURNING id, owner_user_id`,
    );
    const { rows: mufassals } = await db.query(
      `UPDATE mufassal_profiles SET status = 'documents_required', status_reason = 'freelance document expired', online = false, updated_at = now()
        WHERE status = 'approved' AND freelance_doc_expiry < CURRENT_DATE RETURNING user_id`,
    );
    for (const s of stores) {
      await syncChecks(db, 'store', s.id, {}, ['commercial_registration']);
      await audit(db, { action: 'store.documents_expired', entityType: 'store', entityId: s.id });
      notifier.notify(s.owner_user_id, 'application_status', { status: 'documents_required', status_ar: STATUS_AR.documents_required }, { reason: 'commercial registration expired' });
    }
    for (const m of mufassals) {
      await syncChecks(db, 'mufassal', m.user_id, {}, ['freelance_document']);
      await audit(db, { action: 'mufassal.documents_expired', entityType: 'mufassal', entityId: m.user_id });
      notifier.notify(m.user_id, 'application_status', { status: 'documents_required', status_ar: STATUS_AR.documents_required }, { reason: 'freelance document expired' });
    }
    return { stores: stores.length, mufassals: mufassals.length };
  }

  return { syncChecks, flagDuplicateIban, checksOf, approvalBlockers, recordCheck, decide, expireDocuments, loadSubject };
}
