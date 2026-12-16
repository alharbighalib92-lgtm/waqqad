import { describe, it, expect, beforeEach } from "vitest";
import { pool } from "@/db/client";
import { getSetting, updateSetting, listSettingHistory } from "@/server/settings";
import { resetDb, makeUser } from "../helpers";

describe("settings", () => {
  beforeEach(resetDb);

  it("has the spec's initial values", async () => {
    expect(await getSetting("commission_rate")).toBe(0.12);
    expect(await getSetting("mufassal_fee_sar")).toBe(22);
    expect(await getSetting("delivery_commission_rate")).toBe(0);
    expect(await getSetting("sunmi_price_sar")).toBe(750);
    expect(await getSetting("cancel_response_hours")).toBe(48);
    expect(await getSetting("issue_report_hours")).toBe(48);
    expect(await getSetting("doc_expiry_alert_days")).toEqual([30, 7]);
    expect(await getSetting("fasily_free_measurement_promo")).toBe(false);
    expect(await getSetting("service_fee_sar")).toBe(0);
    expect(await getSetting("min_order_sar")).toBeNull();
    expect(await getSetting("max_order_sar")).toBeNull();
  });

  it("records old value, new value, actor and audit on update", async () => {
    const owner = await makeUser("owner", "+966500000001");
    await updateSetting("commission_rate", 0.1, owner);
    expect(await getSetting("commission_rate")).toBe(0.1);
    const h = await listSettingHistory("commission_rate");
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ key: "commission_rate", oldValue: 0.12, newValue: 0.1, actorUserId: owner });
    expect(h[0].at).toBeInstanceOf(Date);
    const a = await pool.query("select action, entity_id from audit_logs");
    expect(a.rows).toEqual([{ action: "settings.update", entity_id: "commission_rate" }]);
  });

  it("rejects a value of the wrong type", async () => {
    const owner = await makeUser("owner", "+966500000001");
    await expect(updateSetting("commission_rate", "12%", owner)).rejects.toThrow();
    await expect(updateSetting("commission_rate", 1.5, owner)).rejects.toThrow();
    expect(await getSetting("commission_rate")).toBe(0.12);
  });
});
