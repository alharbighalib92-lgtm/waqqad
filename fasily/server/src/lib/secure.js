// Encryption of sensitive fields, tokens and Saudi identifier validation.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt } from 'node:crypto';

// AES-256-GCM field encryption. Output: v1.<iv>.<tag>.<ciphertext> (base64url).
export function createFieldCrypto(keyB64) {
  const key = Buffer.from(keyB64, 'base64');
  if (key.length !== 32) throw new Error('DATA_ENCRYPTION_KEY must be 32 bytes, base64-encoded');
  // Separate key for blind indexes so the index never reveals the encryption key.
  const indexKey = createHmac('sha256', key).update('fasily-blind-index-v1').digest();
  return {
    encrypt(plain) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', key, iv);
      const data = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
      return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
    },
    decrypt(blob) {
      const [v, iv, tag, data] = String(blob).split('.');
      if (v !== 'v1') throw new Error('Unknown ciphertext version');
      const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
      d.setAuthTag(Buffer.from(tag, 'base64url'));
      return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
    },
    encryptBuffer(buf) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', key, iv);
      const data = Buffer.concat([c.update(buf), c.final()]);
      return Buffer.concat([Buffer.from('FS1'), iv, c.getAuthTag(), data]);
    },
    decryptBuffer(buf) {
      if (buf.subarray(0, 3).toString() !== 'FS1') throw new Error('Unknown file format');
      const d = createDecipheriv('aes-256-gcm', key, buf.subarray(3, 15));
      d.setAuthTag(buf.subarray(15, 31));
      return Buffer.concat([d.update(buf.subarray(31)), d.final()]);
    },
    // Deterministic keyed hash for uniqueness checks on encrypted values.
    blindIndex: (value) => createHmac('sha256', indexKey).update(String(value)).digest('hex'),
  };
}

export const sha256 = (v) => createHash('sha256').update(v).digest('hex');
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const randomDigits = (n) => Array.from({ length: n }, () => randomInt(0, 10)).join('');

// Saudi mobile: accepts 05XXXXXXXX, 5XXXXXXXX, 9665XXXXXXXX, +9665XXXXXXXX → 05XXXXXXXX.
export function normalizeSaudiMobile(input) {
  const d = String(input ?? '').replace(/[\s-]/g, '').replace(/^\+/, '');
  const local = d.replace(/^(00966|966|0)/, '');
  return /^5\d{8}$/.test(local) ? `0${local}` : null;
}
export const toE164 = (phone05) => `+966${phone05.slice(1)}`;
export const maskPhone = (p) => (p ? `${p.slice(0, 3)}*****${p.slice(-2)}` : null);

// Saudi IBAN: SA + 2 check digits + 2 bank code + 18 account = 24 chars, ISO 7064 mod 97.
export function normalizeIban(input) {
  const iban = String(input ?? '').replace(/\s/g, '').toUpperCase();
  if (!/^SA\d{22}$/.test(iban)) return null;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  const numeric = rearranged.replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  let rem = 0;
  for (const ch of numeric) rem = (rem * 10 + Number(ch)) % 97;
  return rem === 1 ? iban : null;
}
export const maskIban = (last4) => (last4 ? `SA** **** **** **** **** ${last4}` : null);

// Saudi national ID (starts with 1) or Iqama (starts with 2): 10 digits, Luhn checksum.
export function isValidSaudiId(input) {
  const id = String(input ?? '');
  if (!/^[12]\d{9}$/.test(id)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    let n = Number(id[i]);
    if (i % 2 === 0) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}

// Commercial Registration / unified number: 10 digits (unified numbers start with 7).
export const isValidCrNumber = (v) => /^\d{10}$/.test(String(v ?? ''));
// VAT registration number: 15 digits, starting and ending with 3.
export const isValidVatNumber = (v) => /^3\d{13}3$/.test(String(v ?? ''));
