import { timingSafeEqual, createHash } from 'node:crypto';

// Constant-time string comparison (hashing first makes lengths equal).
export function safeEqual(a, b) {
  const ha = createHash('sha256').update(String(a ?? '')).digest();
  const hb = createHash('sha256').update(String(b ?? '')).digest();
  return timingSafeEqual(ha, hb) && String(a ?? '').length > 0;
}
