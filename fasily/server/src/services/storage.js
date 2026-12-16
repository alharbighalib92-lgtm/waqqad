// Encrypted file storage on a private directory (no public URL ever points here).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

export function createStorage({ config, crypto }) {
  const root = resolve(config.STORAGE_DIR);
  const pathOf = (key) => {
    if (!/^[a-z]+\/[0-9a-f-]{36}$/.test(key)) throw new Error('Invalid storage key');
    return join(root, key);
  };
  return {
    async put(prefix, buffer) {
      const key = `${prefix}/${randomUUID()}`;
      await mkdir(join(root, prefix), { recursive: true, mode: 0o700 });
      await writeFile(pathOf(key), crypto.encryptBuffer(buffer), { mode: 0o600 });
      return key;
    },
    async get(key) {
      return crypto.decryptBuffer(await readFile(pathOf(key)));
    },
  };
}

// File type by content (magic numbers), never by the name or the client's claim.
export function sniffMime(buf) {
  if (buf.length > 4 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

// Decodes base64 (optionally a data: URL) into a Buffer with a size limit.
export function decodeBase64File(input, maxBytes) {
  const s = String(input ?? '').replace(/^data:[^;]+;base64,/, '');
  if (!/^[A-Za-z0-9+/=\s]+$/.test(s)) return null;
  const buf = Buffer.from(s, 'base64');
  if (!buf.length || buf.length > maxBytes) return null;
  return buf;
}
