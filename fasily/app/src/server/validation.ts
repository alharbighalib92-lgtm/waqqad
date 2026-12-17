import { toAsciiDigits } from "./digits";

export function normaliseIban(s: string): string {
  return toAsciiDigits(s ?? "").replace(/\s+/g, "").toUpperCase();
}

/** Saudi IBAN: SA + 2 check digits + 20 digits, ISO 13616 mod-97 check. */
export function isValidIban(input: string): boolean {
  const s = normaliseIban(input);
  if (!/^SA\d{22}$/.test(s)) return false;
  const rearranged = s.slice(4) + s.slice(0, 4);
  const numeric = rearranged.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rem = 0;
  for (const ch of numeric) rem = (rem * 10 + Number(ch)) % 97;
  return rem === 1;
}

export function maskIban(input: string): string {
  const s = normaliseIban(input);
  return `SA•• •••• •••• •••• •••• ${s.slice(-4)}`;
}

export function normaliseDigits(s: string): string {
  return toAsciiDigits(s ?? "").replace(/\s+/g, "");
}

export function isValidCr(input: string): boolean {
  return /^\d{10}$/.test(normaliseDigits(input));
}

/** Saudi national ID (starts 1) or iqama (starts 2), 10 digits, Luhn-style checksum. */
export function isValidNationalId(input: string): boolean {
  const s = normaliseDigits(input);
  if (!/^[12]\d{9}$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const d = Number(s[i]);
    if (i % 2 === 0) {
      const x = d * 2;
      sum += Math.floor(x / 10) + (x % 10);
    } else sum += d;
  }
  return sum % 10 === 0;
}

/** A document is valid only if it expires strictly after today (Asia/Riyadh calendar day). */
export function isNotExpired(isoDate: string, today: Date = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate ?? "")) return false;
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return false;
  return isoDate > riyadhDate(today);
}

export function riyadhDate(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(d);
}
