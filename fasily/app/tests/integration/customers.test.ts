import { describe, it, expect, beforeEach } from "vitest";
import { pool } from "@/db/client";
import { issueOtp } from "@/server/otp";
import { latestDevCode } from "@/server/sms";
import { registerCustomer, loginCustomer } from "@/server/customers";
import { resetDb } from "../helpers";

async function otpFor(phone: string, purpose: "register" | "login") {
  await issueOtp(phone, purpose);
  return (await latestDevCode(phone))!;
}

describe("customer registration", () => {
  beforeEach(resetDb);

  it("creates a customer with a customer number when the OTP is right", async () => {
    const otp = await otpFor("+966501234567", "register");
    const r = await registerCustomer({ fullName: "عبدالله محمد", phone: "0501234567", otp });
    expect(r).toMatchObject({ ok: true, customerNo: "FC-000001" });
    const u = await pool.query("select kind, full_name, phone from users");
    expect(u.rows).toEqual([{ kind: "customer", full_name: "عبدالله محمد", phone: "+966501234567" }]);
  });

  it("creates nothing when the OTP is wrong", async () => {
    await otpFor("+966501234567", "register");
    const r = await registerCustomer({ fullName: "عبدالله محمد", phone: "0501234567", otp: "999999x" });
    expect(r).toEqual({ ok: false, reason: "otp_invalid" });
    expect((await pool.query("select count(*)::int n from users")).rows[0].n).toBe(0);
  });

  it("refuses the same phone twice in any shape", async () => {
    const a = await otpFor("+966501234567", "register");
    await registerCustomer({ fullName: "أحمد علي", phone: "0501234567", otp: a });
    const b = await otpFor("+966501234567", "register");
    const r = await registerCustomer({ fullName: "بدر سعد", phone: "+966 50 123 4567", otp: b });
    expect(r).toEqual({ ok: false, reason: "phone_taken" });
  });

  it("refuses an invalid phone or empty name", async () => {
    expect(await registerCustomer({ fullName: "أحمد", phone: "12345", otp: "000000" })).toEqual({ ok: false, reason: "invalid" });
    expect(await registerCustomer({ fullName: " ", phone: "0501234567", otp: "000000" })).toEqual({ ok: false, reason: "invalid" });
  });

  it("logs in an existing customer with OTP, and refuses an unknown phone", async () => {
    const a = await otpFor("+966501234567", "register");
    await registerCustomer({ fullName: "أحمد علي", phone: "0501234567", otp: a });
    const l = await otpFor("+966501234567", "login");
    const r = await loginCustomer({ phone: "0501234567", otp: l });
    expect(r.ok).toBe(true);
    const x = await otpFor("+966509999999", "login");
    expect(await loginCustomer({ phone: "0509999999", otp: x })).toEqual({ ok: false, reason: "no_account" });
  });
});
