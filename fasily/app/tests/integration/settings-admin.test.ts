import { describe, it, expect, beforeEach } from "vitest";
import { changeSetting } from "@/server/settings-admin";
import { getSetting } from "@/server/settings";
import { createOwner, createStaff, setStaffPermissions } from "@/server/staff";
import { issueOtp } from "@/server/otp";
import { latestDevCode } from "@/server/sms";
import { resetDb } from "../helpers";
import { pool } from "@/db/client";

const SID = "33333333-3333-3333-3333-333333333333";

async function code(phone: string) {
  await issueOtp(phone, "settings_2fa");
  return (await latestDevCode(phone))!;
}

describe("changing settings from the owner portal", () => {
  beforeEach(resetDb);

  it("does not spend the sign-in code budget on settings codes", async () => {
    await createOwner({ fullName: "مالك", phone: "0500000001", password: "Owner2026x" });
    for (let i = 0; i < 3; i++) await issueOtp("+966500000001", "owner_2fa");
    expect(await issueOtp("+966500000001", "settings_2fa")).toEqual({ ok: true });
  });

  it("lets one verified code cover further changes in the same session for 10 minutes, and no other session", async () => {
    const o = await createOwner({ fullName: "مالك", phone: "0500000001", password: "Owner2026x" });
    if (!o.ok) throw new Error();
    const sid = "11111111-1111-1111-1111-111111111111";
    expect(await changeSetting({ key: "commission_rate", raw: "10", actorUserId: o.userId, sessionId: sid, otp: await code("+966500000001") })).toEqual({ ok: true });
    expect(await changeSetting({ key: "mufassal_fee_sar", raw: "25", actorUserId: o.userId, sessionId: sid, otp: "" })).toEqual({ ok: true });
    expect(await changeSetting({ key: "sunmi_price_sar", raw: "700", actorUserId: o.userId, sessionId: "22222222-2222-2222-2222-222222222222", otp: "" })).toEqual({ ok: false, error: "otp_invalid" });
    await pool.query("update rate_events set at = now() - interval '11 minutes' where key = $1", [`stepup:${sid}`]);
    expect(await changeSetting({ key: "sunmi_price_sar", raw: "700", actorUserId: o.userId, sessionId: sid, otp: "" })).toEqual({ ok: false, error: "otp_invalid" });
  });

  it("needs a valid SMS code", async () => {
    const o = await createOwner({ fullName: "مالك", phone: "0500000001", password: "Owner2026x" });
    if (!o.ok) throw new Error();
    expect(await changeSetting({ key: "commission_rate", raw: "10", actorUserId: o.userId, sessionId: SID, otp: "000000x" })).toEqual({ ok: false, error: "otp_invalid" });
    expect(await getSetting("commission_rate")).toBe(0.12);
    expect(await changeSetting({ key: "commission_rate", raw: "10", actorUserId: o.userId, sessionId: SID, otp: await code("+966500000001") })).toEqual({ ok: true });
    expect(await getSetting("commission_rate")).toBe(0.1);
  });

  it("refuses finance settings to staff without settings.finance, and allows operations with settings.operations", async () => {
    const o = await createOwner({ fullName: "مالك", phone: "0500000001", password: "Owner2026x" });
    if (!o.ok) throw new Error();
    const s = await createStaff({ fullName: "موظف", phone: "0500000002", password: "Staff2026x" }, o.userId);
    if (!s.ok) throw new Error();
    await setStaffPermissions(s.userId, ["settings.operations"], o.userId);
    expect(await changeSetting({ key: "mufassal_fee_sar", raw: "25", actorUserId: s.userId, sessionId: SID, otp: await code("+966500000002") })).toEqual({ ok: false, error: "forbidden" });
    expect(await changeSetting({ key: "cancel_response_hours", raw: "24", actorUserId: s.userId, sessionId: SID, otp: await code("+966500000002") })).toEqual({ ok: true });
    expect(await getSetting("cancel_response_hours")).toBe(24);
  });

  it("parses each unit from the form", async () => {
    const o = await createOwner({ fullName: "مالك", phone: "0500000001", password: "Owner2026x" });
    if (!o.ok) throw new Error();
    const ok = async (key: Parameters<typeof changeSetting>[0]["key"], raw: string) =>
      changeSetting({ key, raw, actorUserId: o.userId, sessionId: SID, otp: await code("+966500000001") });
    expect(await ok("min_order_sar", "")).toEqual({ ok: true });
    expect(await getSetting("min_order_sar")).toBeNull();
    // OTP sends are rate-limited to 3 per 10 minutes, so clear between batches
    const { pool } = await import("@/db/client");
    await pool.query("delete from rate_events");
    expect(await ok("doc_expiry_alert_days", "30، 14, 7")).toEqual({ ok: true });
    expect(await getSetting("doc_expiry_alert_days")).toEqual([30, 14, 7]);
    expect(await ok("fasily_free_measurement_promo", "on")).toEqual({ ok: true });
    expect(await getSetting("fasily_free_measurement_promo")).toBe(true);
    await pool.query("delete from rate_events");
    expect(await ok("commission_rate", "150")).toEqual({ ok: false, error: "invalid_value" });
  });
});
