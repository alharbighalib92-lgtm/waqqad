import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { issueOtp, verifyOtp } from "@/server/otp";
import { getSmsProvider, latestDevCode } from "@/server/sms";
import { resetConfigForTests } from "@/server/config";
import { resetDb } from "../helpers";

const phone = "+966501234567";

describe("OTP", () => {
  beforeEach(resetDb);

  it("verifies the right code once only", async () => {
    expect(await issueOtp(phone, "register")).toEqual({ ok: true });
    const code = await latestDevCode(phone);
    expect(code).toMatch(/^\d{6}$/);
    expect(await verifyOtp(phone, "register", code!)).toBe(true);
    expect(await verifyOtp(phone, "register", code!)).toBe(false);
  });

  it("does not accept a code issued for another purpose", async () => {
    await issueOtp(phone, "login");
    const code = await latestDevCode(phone);
    expect(await verifyOtp(phone, "register", code!)).toBe(false);
  });

  it("locks after 5 wrong attempts even if the 6th is right", async () => {
    await issueOtp(phone, "login");
    const code = (await latestDevCode(phone))!;
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect(await verifyOtp(phone, "login", wrong)).toBe(false);
    expect(await verifyOtp(phone, "login", code)).toBe(false);
  });

  it("rate-limits the 4th send within 10 minutes", async () => {
    for (let i = 0; i < 3; i++) expect(await issueOtp(phone, "login")).toEqual({ ok: true });
    expect(await issueOtp(phone, "login")).toEqual({ ok: false, reason: "rate_limited" });
  });

  it("rejects an expired code", async () => {
    await issueOtp(phone, "login");
    const code = (await latestDevCode(phone))!;
    const { pool } = await import("@/db/client");
    await pool.query("update otp_codes set expires_at = now() - interval '1 second'");
    expect(await verifyOtp(phone, "login", code)).toBe(false);
  });
});

describe("SMS provider", () => {
  afterEach(() => {
    process.env.APP_ENV = "test";
    resetConfigForTests();
  });
  it("refuses the dev provider in production", () => {
    process.env.APP_ENV = "production";
    resetConfigForTests();
    expect(() => getSmsProvider()).toThrow(/SMS provider/);
  });
});
