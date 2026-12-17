import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { toAsciiDigits } from "./digits";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

/**
 * ٢٠٢٦ typed on an Arabic keyboard and 2026 typed on a Latin one are the same password: digits are made
 * ASCII before hashing and before checking, so the app, the website and either keyboard always agree.
 */
const canonical = (pw: string) => toAsciiDigits(pw);

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(canonical(pw), salt, 64);
  return ["scrypt", salt.toString("hex"), key.toString("hex")].join(":");
}

export async function verifyPassword(pw: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const [alg, saltHex, keyHex] = stored.split(":");
  if (alg !== "scrypt" || !saltHex || !keyHex) return false;
  const key = await scrypt(canonical(pw), Buffer.from(saltHex, "hex"), 64);
  const expected = Buffer.from(keyHex, "hex");
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** At least 8 characters with a letter and a digit. */
export function isStrongPassword(pw: string): boolean {
  return typeof pw === "string" && pw.length >= 8 && /[A-Za-z]/.test(pw) && /\d/.test(canonical(pw));
}
