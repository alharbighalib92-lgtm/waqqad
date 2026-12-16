// Helpers shared by store and Al-Mufassal applications.
import { badRequest } from '../../lib/errors.js';

// Every referenced document must belong to the applicant and be of the expected kind.
export async function attachDocuments(c, { ownerId, subjectType, subjectId, docs }) {
  const entries = Object.entries(docs).filter(([, id]) => id);
  const ids = entries.map(([, id]) => id);
  const { rows } = await c.query('SELECT id, kind FROM documents WHERE id = ANY($1::uuid[]) AND owner_user_id = $2 AND deleted_at IS NULL', [ids, ownerId]);
  for (const [kind, id] of entries) {
    const d = rows.find((r) => r.id === id);
    if (!d) throw badRequest('invalid_document', `Document for ${kind} not found`);
    if (d.kind !== kind) throw badRequest('invalid_document', `Document ${id} is a ${d.kind}, expected ${kind}`);
  }
  const before = (await c.query('SELECT document_id FROM application_documents WHERE subject_type = $1 AND subject_id = $2', [subjectType, subjectId])).rows.map((r) => r.document_id).sort();
  await c.query('DELETE FROM application_documents WHERE subject_type = $1 AND subject_id = $2', [subjectType, subjectId]);
  for (const id of ids) {
    await c.query('INSERT INTO application_documents (subject_type, subject_id, document_id) VALUES ($1, $2, $3)', [subjectType, subjectId, id]);
  }
  return before.join() !== [...ids].sort().join();   // true when the set of documents changed
}

export async function applicationDocuments(c, subjectType, subjectId) {
  return (await c.query(
    `SELECT d.id, d.kind, d.mime, d.size_bytes, d.created_at FROM application_documents a JOIN documents d ON d.id = a.document_id
      WHERE a.subject_type = $1 AND a.subject_id = $2 ORDER BY d.kind`,
    [subjectType, subjectId],
  )).rows;
}

// What the applicant sees about their checks: status only (staff notes stay internal).
export const publicChecks = (checks) => checks.map((c) => ({ check: c.check_type, status: c.status }));
