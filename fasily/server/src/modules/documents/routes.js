// Private documents (commercial registration, IBAN certificate, ID, freelance document).
// Encrypted at rest, never publicly addressable; readable by the owner, and by staff with
// documents:read (every staff view is audited).
import { z } from 'zod';
import { badRequest, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { parse, uuidParam } from '../../lib/validate.js';
import { decodeBase64File, sniffMime } from '../../services/storage.js';

const MAX_BYTES = 8 * 1024 * 1024;
const KINDS = ['cr_certificate', 'iban_certificate', 'authorization_letter', 'ownership_proof', 'national_id', 'freelance_certificate', 'personal_photo', 'other'];

export function presentDocument(d) {
  return { id: d.id, kind: d.kind, mime: d.mime, size_bytes: d.size_bytes, created_at: d.created_at };
}

export async function documentRoutes(app, { db, storage }) {
  app.post('/v1/documents', {
    preHandler: app.requireRole('partner', 'mufassal'),
    bodyLimit: 12 * 1024 * 1024,
    config: { rateLimit: { max: 30, timeWindow: '1 hour' } },
  }, async (req, reply) => {
    const b = parse(z.object({ kind: z.enum(KINDS), file: z.string().min(10) }), req.body);
    const buf = decodeBase64File(b.file, MAX_BYTES);
    if (!buf) throw badRequest('invalid_file', 'Send the file as base64, at most 8 MB');
    const mime = sniffMime(buf);
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(mime)) throw badRequest('invalid_file_type', 'Only PDF, JPEG or PNG files are accepted');
    const { createHash } = await import('node:crypto');
    const key = await storage.put('documents', buf);
    const d = (await db.query(
      `INSERT INTO documents (owner_user_id, kind, mime, size_bytes, sha256, storage_key) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [req.user.id, b.kind, mime, buf.length, createHash('sha256').update(buf).digest('hex'), key],
    )).rows[0];
    return reply.code(201).send(presentDocument(d));
  });

  app.get('/v1/documents/:id', { preHandler: app.authenticate }, async (req, reply) => {
    const d = (await db.query('SELECT * FROM documents WHERE id = $1 AND owner_user_id = $2 AND deleted_at IS NULL', [uuidParam(req.params.id, 'Document'), req.user.id])).rows[0];
    if (!d) throw notFound('Document');
    return sendDocument(reply, d, storage);
  });

  // Staff view (documents:read), audited.
  app.get('/v1/admin/documents/:id', { preHandler: app.requirePermission('documents:read') }, async (req, reply) => {
    const d = (await db.query('SELECT * FROM documents WHERE id = $1 AND deleted_at IS NULL', [uuidParam(req.params.id, 'Document')])).rows[0];
    if (!d) throw notFound('Document');
    await audit(db, { actor: req.user, action: 'document.viewed', entityType: 'document', entityId: d.id, details: { owner: d.owner_user_id, kind: d.kind }, ip: req.ip });
    return sendDocument(reply, d, storage);
  });
}

async function sendDocument(reply, d, storage) {
  const buf = await storage.get(d.storage_key);
  return reply
    .header('Content-Type', d.mime)
    .header('Content-Disposition', `inline; filename="${d.kind}.${d.mime === 'application/pdf' ? 'pdf' : d.mime.split('/')[1]}"`)
    .header('Cache-Control', 'private, no-store')
    .header('X-Content-Type-Options', 'nosniff')
    .send(buf);
}
