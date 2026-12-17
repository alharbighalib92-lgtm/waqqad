import { describe, it, expect, beforeEach } from "vitest";
import { pool } from "@/db/client";
import { startPasswordLogin, finishPasswordLogin } from "@/server/auth";
import { hashPassword } from "@/server/password";
import { latestDevCode } from "@/server/sms";
import { issueOtp } from "@/server/otp";
import { resetDb } from "../helpers";

async function user(kind: string, phone: string, pw: string) {
  const r = await pool.query("insert into users (kind, full_name, phone, password_hash) values ($1,'x y',$2,$3) returning id", [kind, phone, await hashPassword(pw)]);
  return r.rows[0].id as string;
}

describe("password + OTP sign-in", () => {
  beforeEach(resetDb);

  it("sends a code only after the right password, then signs in with the code", async () => {
    const id = await user("partner", "+966551112222", "Store2026x");
    expect(await startPasswordLogin("partner", "0551112222", "wrong-pass1")).toEqual({ ok: false, reason: "bad_credentials" });
    expect(await latestDevCode("+966551112222")).toBeNull();
    const st = await startPasswordLogin("partner", "0551112222", "Store2026x");
    if (!st.ok) throw new Error(st.reason);
    expect(st.phone).toBe("+966551112222");
    const code = (await latestDevCode("+966551112222"))!;
    expect(await finishPasswordLogin("partner", st.challenge, code)).toEqual({ ok: true, userId: id });
  });

  it("does not let a partner sign in to the owner portal", async () => {
    await user("partner", "+966551112222", "Store2026x");
    expect(await startPasswordLogin("owner", "0551112222", "Store2026x")).toEqual({ ok: false, reason: "bad_credentials" });
  });

  it("refuses a wrong code", async () => {
    await user("owner", "+966500000001", "Owner2026x");
    const st = await startPasswordLogin("owner", "0500000001", "Owner2026x");
    if (!st.ok) throw new Error(st.reason);
    expect(await finishPasswordLogin("owner", st.challenge, "000000x")).toEqual({ ok: false, reason: "otp_invalid" });
  });

  it("locks the password step after 5 failures in 15 minutes", async () => {
    await user("partner", "+966551112222", "Store2026x");
    for (let i = 0; i < 5; i++) await startPasswordLogin("partner", "0551112222", "nope-nope1");
    expect(await startPasswordLogin("partner", "0551112222", "Store2026x")).toEqual({ ok: false, reason: "locked" });
  });

  it("does not accept a customer sign-in code as the owner's second factor", async () => {
    await user("owner", "+966500000001", "Owner2026x");
    await user("customer", "+966500000001", "unused-pw1");
    const st = await startPasswordLogin("owner", "0500000001", "Owner2026x");
    if (!st.ok) throw new Error(st.reason);
    await issueOtp("+966500000001", "login"); // what the customer sign-in page sends
    const customerCode = (await latestDevCode("+966500000001"))!;
    expect(await finishPasswordLogin("owner", st.challenge, customerCode)).toEqual({ ok: false, reason: "otp_invalid" });
  });

  it("refuses a second step that did not come from a correct password on the same portal", async () => {
    await user("owner", "+966500000001", "Owner2026x");
    await user("partner", "+966551112222", "Store2026x");
    const st = await startPasswordLogin("partner", "0551112222", "Store2026x");
    if (!st.ok) throw new Error(st.reason);
    const code = (await latestDevCode("+966551112222"))!;
    expect(await finishPasswordLogin("owner", st.challenge, code)).toEqual({ ok: false, reason: "otp_invalid" });
    const forged = st.challenge.replace(/^[^.]+/, "00000000-0000-0000-0000-000000000000");
    expect(await finishPasswordLogin("partner", forged, code)).toEqual({ ok: false, reason: "otp_invalid" });
    expect(await finishPasswordLogin("partner", "", code)).toEqual({ ok: false, reason: "otp_invalid" });
  });
});
