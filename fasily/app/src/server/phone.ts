import { toAsciiDigits } from "./digits";

/** Normalises any common shape of a Saudi mobile number to +9665XXXXXXXX, or null if it is not one. */
export function normalisePhone(input: string): string | null {
  let s = toAsciiDigits(input ?? "").replace(/[\s\-()]/g, "");
  if (s.startsWith("+")) s = s.slice(1);
  else if (s.startsWith("00")) s = s.slice(2);
  if (!/^\d+$/.test(s)) return null;
  if (s.startsWith("966")) s = s.slice(3);
  if (s.startsWith("0")) s = s.slice(1);
  if (!/^5\d{8}$/.test(s)) return null;
  return `+966${s}`;
}

/** +966501234567 → 050 123 4567 for display. */
export function formatPhone(p: string): string {
  const local = "0" + p.replace(/^\+966/, "");
  return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
}
