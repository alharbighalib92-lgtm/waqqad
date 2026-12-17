import { randomUUID } from "node:crypto";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import type { PoolClient } from "pg";
import { pool } from "@/db/client";
import { config } from "./config";
import { audit } from "./audit";
import { can } from "./access-core";

export type UploadedFile = { name: string; type: string; bytes: Buffer };

export const MAX_DOC_BYTES = 10 * 1024 * 1024;

/** Detects the real type from the first bytes; the browser's claim and the extension are not trusted. */
export function sniffMime(bytes: Buffer): "application/pdf" | "image/jpeg" | "image/png" | null {
  if (bytes.length >= 4 && bytes.subarray(0, 4).toString("latin1") === "%PDF") return "application/pdf";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  return null;
}

export function checkUpload(f: UploadedFile | undefined | null): string | null {
  if (!f || f.bytes.length === 0) return "الملف مطلوب.";
  if (f.bytes.length > MAX_DOC_BYTES) return "حجم الملف أكبر من 10 ميجابايت.";
  if (!sniffMime(f.bytes)) return "نقبل ملفات PDF أو JPG أو PNG فقط.";
  return null;
}

const EXT = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" } as const;

function docsDir() {
  return path.resolve(process.cwd(), config().storageDir, "documents");
}

/** Stores a document outside the public folder and records it. Caller must have run checkUpload. */
export async function saveDocument(
  input: {
    ownerKind: "partner" | "mufassal";
    ownerId: string;
    ownerUserId: string;
    docType: string;
    file: UploadedFile;
    expiresOn?: string | null;
    uploadedBy: string;
  },
  client: Pick<PoolClient, "query"> = pool,
): Promise<string> {
  const mime = sniffMime(input.file.bytes);
  if (!mime || input.file.bytes.length > MAX_DOC_BYTES) throw new Error("invalid upload");
  const key = `${randomUUID()}.${EXT[mime]}`;
  await mkdir(docsDir(), { recursive: true });
  await writeFile(path.join(docsDir(), key), input.file.bytes, { mode: 0o600 });
  const r = await client.query(
    `insert into documents (owner_kind, owner_id, owner_user_id, doc_type, storage_key, mime, size, original_name, expires_on, uploaded_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
    [
      input.ownerKind,
      input.ownerId,
      input.ownerUserId,
      input.docType,
      key,
      mime,
      input.file.bytes.length,
      input.file.name.slice(0, 200),
      input.expiresOn ?? null,
      input.uploadedBy,
    ],
  );
  return r.rows[0].id;
}

/**
 * Returns the file only to: the user the document belongs to, the owner, or staff with verification.review.
 * Every successful read by anyone other than the document's own user is audited (spec §7.2).
 */
export async function readDocumentForUser(
  docId: string,
  userId: string,
): Promise<{ bytes: Buffer; mime: string; name: string } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(docId)) return null;
  const r = await pool.query("select owner_user_id, storage_key, mime, original_name from documents where id = $1", [docId]);
  const d = r.rows[0];
  if (!d) return null;
  const isOwnDoc = d.owner_user_id === userId;
  if (!isOwnDoc && !(await can(userId, "verification.review"))) return null;
  const bytes = await readFile(path.join(docsDir(), path.basename(d.storage_key)));
  if (!isOwnDoc) await audit({ actorUserId: userId, action: "document.open", entity: "document", entityId: docId });
  return { bytes, mime: d.mime, name: d.original_name };
}

/** Converts a browser File from a form into an UploadedFile. */
export async function fromFormFile(v: FormDataEntryValue | null): Promise<UploadedFile | undefined> {
  if (!v || typeof v === "string" || v.size === 0) return undefined;
  return { name: v.name, type: v.type, bytes: Buffer.from(await v.arrayBuffer()) };
}
