import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { pool } from "@/db/client";
import * as sf from "@/server/storefront";
import * as cat from "@/server/catalog";
import { listPublicStores } from "@/server/partners";
import { resetDb, makeUser } from "../helpers";

let n = 0;
async function store(status: "approved" | "pending" | "suspended" = "approved") {
  n++;
  const userId = await makeUser("partner", `+96656${String(1000000 + n)}`);
  const r = await pool.query(
    `insert into partners (owner_user_id, trade_name, owner_name, cr_number, cr_expiry, national_address, city, iban, bank_name, store_description, status, terms_accepted_at)
     values ($1, $2, 'مالك', $3, '2030-01-01', 'RRRD2929', 'الرياض', 'SA0380000000608010167519', 'مصرف الراجحي', 'تفصيل ثياب رجالية', $4, now()) returning id`,
    [userId, `واجهة ${n}`, String(1020000000 + n), status],
  );
  return { userId, storeId: r.rows[0].id as string };
}

const JPEG = () => ({ name: "b.jpg", type: "image/jpeg", bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x0c, ...Buffer.from("Exif\0\0GPS!"), 0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]) });
/** YYYY-MM-DD in Riyadh, `offset` days from today. */
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" });
const offer = (o: Partial<sf.OfferInput> = {}): sf.OfferInput => ({ title: "تخفيضات الصيف", percent: "20", scope: "summer", startsOn: day(0), endsOn: day(7), ...o });
const fileOf = async (mediaId: string) => {
  const r = await pool.query("select storage_key from store_media where id = $1", [mediaId]);
  return path.join(sf.storeMediaDir(), r.rows[0].storage_key);
};
/** An active fabric in the given season; visible to customers only when it has a photo. */
async function fabric(userId: string, season: cat.Season, photo = true) {
  const f = await cat.createFabric(userId, { name: "قماش", season, color: "أبيض", material: "قطن", price: "250" });
  if (!f.ok) throw new Error(f.error);
  if (photo) {
    const p = await cat.addFabricPhoto(userId, f.fabric.id, JPEG());
    if (!p.ok) throw new Error(p.error);
  }
  await pool.query("update fabrics set active = true where id = $1", [f.fabric.id]);
  return f.fabric.id;
}
const actions = async () => (await pool.query("select action from audit_logs order by id")).rows.map((x) => x.action);

describe("store front", () => {
  beforeEach(resetDb);

  it("saves contact details, accepting Arabic digits and refusing malformed numbers", async () => {
    const s = await store();
    const ok = await sf.saveProfile(s.userId, { contactPhone: "٠٥٥١٢٣٤٥٦٧", whatsapp: "055 123 4567", district: "حي النرجس", hours: "4 م – 11 م" });
    expect(ok).toMatchObject({ ok: true, profile: { contactPhone: "0551234567", whatsapp: "0551234567", district: "حي النرجس", hours: "4 م – 11 م" } });
    const bad = await sf.saveProfile(s.userId, { contactPhone: "12345", whatsapp: "0112345678", district: "ح".repeat(41) });
    expect(bad).toMatchObject({ ok: false, status: 400 });
    if (bad.ok) return;
    expect(Object.keys(bad.errors!).sort()).toEqual(["contactPhone", "district", "whatsapp"]);
    const cleared = await sf.saveProfile(s.userId, { contactPhone: "", whatsapp: "", district: "", hours: "" });
    expect(cleared).toMatchObject({ ok: true, profile: { contactPhone: null, whatsapp: null, district: null, hours: null } });
    expect(await actions()).toContain("store.profile.update");
  });

  it("keeps one banner: a new one replaces the old file, and metadata is stripped", async () => {
    const s = await store();
    const a = await sf.addStoreMedia(s.userId, "banner", JPEG());
    if (!a.ok) throw new Error(a.error);
    const firstFile = await fileOf(a.media[0].id);
    expect(fs.readFileSync(firstFile).toString("latin1")).not.toContain("Exif");
    const b = await sf.addStoreMedia(s.userId, "banner", JPEG());
    if (!b.ok) throw new Error(b.error);
    expect(b.media.filter((m) => m.kind === "banner")).toHaveLength(1);
    expect(b.media[0].id).not.toBe(a.media[0].id);
    expect(fs.existsSync(firstFile)).toBe(false);
    expect(b.media[0].url).toBe(`/api/v1/media/store/${b.media[0].id}`);
  });

  it("allows eight gallery photos and refuses a ninth", async () => {
    const s = await store();
    for (let i = 0; i < 8; i++) expect((await sf.addStoreMedia(s.userId, "gallery", JPEG())).ok).toBe(true);
    expect(await sf.addStoreMedia(s.userId, "gallery", JPEG())).toMatchObject({ ok: false, status: 400, error: "الحد 8 صور في المعرض." });
  });

  it("refuses a non-image and an unknown kind", async () => {
    const s = await store();
    expect(await sf.addStoreMedia(s.userId, "gallery", { name: "x.pdf", type: "application/pdf", bytes: Buffer.from("%PDF-1.4") })).toMatchObject({ ok: false, status: 400 });
    expect(await sf.addStoreMedia(s.userId, "poster" as never, JPEG())).toMatchObject({ ok: false, status: 400 });
  });

  it("does not let one store remove another store's photo", async () => {
    const a = await store();
    const b = await store();
    const r = await sf.addStoreMedia(a.userId, "logo", JPEG());
    if (!r.ok) throw new Error(r.error);
    const file = await fileOf(r.media[0].id);
    expect(await sf.removeStoreMedia(b.userId, r.media[0].id)).toMatchObject({ ok: false, status: 404 });
    expect(fs.existsSync(file)).toBe(true);
    const own = await sf.removeStoreMedia(a.userId, r.media[0].id);
    expect(own).toMatchObject({ ok: true, media: [] });
    expect(fs.existsSync(file)).toBe(false);
    expect(await actions()).toEqual(expect.arrayContaining(["store.media.add", "store.media.remove"]));
  });

  it("keeps a store that is not approved closed for edits and for the public", async () => {
    const p = await store("pending");
    expect(await sf.saveProfile(p.userId, { contactPhone: "0551234567" })).toMatchObject({ ok: false, status: 403 });
    expect(await sf.addStoreMedia(p.userId, "banner", JPEG())).toMatchObject({ ok: false, status: 403 });
    expect(await sf.setOffer(p.userId, offer())).toMatchObject({ ok: false, status: 403 });
    expect(await sf.publicStorefront(p.storeId)).toBeNull();

    const s = await store();
    const m = await sf.addStoreMedia(s.userId, "banner", JPEG());
    if (!m.ok) throw new Error(m.error);
    expect(await sf.readStoreMedia(m.media[0].id)).not.toBeNull();
    await pool.query("update partners set status = 'suspended' where id = $1", [s.storeId]);
    expect(await sf.readStoreMedia(m.media[0].id)).toBeNull();
    expect(await sf.publicStorefront(s.storeId)).toBeNull();
  });

  it("validates the offer and accepts Arabic digits", async () => {
    const s = await store();
    for (const bad of [offer({ percent: "0" }), offer({ percent: "71" }), offer({ percent: "abc" }), offer({ title: "ع" }), offer({ startsOn: day(5), endsOn: day(2) }), offer({ startsOn: day(-9), endsOn: day(-1) }), offer({ scope: "spring" as never }), offer({ endsOn: "2026-13-40" })])
      expect(await sf.setOffer(s.userId, bad)).toMatchObject({ ok: false, status: 400 });
    const ok = await sf.setOffer(s.userId, offer({ percent: "٢٠" }));
    expect(ok).toMatchObject({ ok: true, offer: { title: "تخفيضات الصيف", percent: 20, scope: "summer", startsOn: day(0), endsOn: day(7) } });
    expect((await sf.getStorefront(s.userId)) as unknown).toMatchObject({ ok: true, offer: { percent: 20 } });
    expect(await sf.clearOffer(s.userId)).toEqual({ ok: true });
    expect(await sf.getStorefront(s.userId)).toMatchObject({ ok: true, offer: null });
    expect(await actions()).toEqual(expect.arrayContaining(["store.offer.set", "store.offer.clear"]));
  });

  it("shows the offer to the public only between its dates", async () => {
    const s = await store();
    await fabric(s.userId, "summer");
    await sf.setOffer(s.userId, offer({ startsOn: day(1), endsOn: day(8) }));
    expect((await sf.publicStorefront(s.storeId))!.offer).toBeNull();
    await sf.setOffer(s.userId, offer());
    expect((await sf.publicStorefront(s.storeId))!.offer).toEqual({ title: "تخفيضات الصيف", percent: 20, scope: "summer", endsOn: day(7) });
  });

  it("prices a fabric after the offer only when the offer covers its season", () => {
    expect(sf.salePrice(25000, { percent: 20, scope: "summer" }, "summer")).toBe(20000);
    expect(sf.salePrice(25000, { percent: 20, scope: "summer" }, "winter")).toBeNull();
    expect(sf.salePrice(25000, { percent: 20, scope: "summer" }, "all")).toBeNull();
    expect(sf.salePrice(9999, { percent: 15, scope: "all" }, "all")).toBe(8499);
    expect(sf.salePrice(9999, { percent: 15, scope: "all" }, "winter")).toBe(8499);
    expect(sf.salePrice(25000, null, "summer")).toBeNull();
  });

  it("gives the public page the store's banner, logo, gallery and contact", async () => {
    const s = await store();
    await sf.addStoreMedia(s.userId, "banner", JPEG());
    await sf.addStoreMedia(s.userId, "logo", JPEG());
    await sf.addStoreMedia(s.userId, "gallery", JPEG());
    await sf.saveProfile(s.userId, { contactPhone: "920012345", hours: "يومياً 4 م – 11 م" });
    const pub = (await sf.publicStorefront(s.storeId))!;
    expect(pub.bannerUrl).toMatch(/^\/api\/v1\/media\/store\//);
    expect(pub.logoUrl).toMatch(/^\/api\/v1\/media\/store\//);
    expect(pub.gallery).toHaveLength(1);
    expect(pub.contact).toEqual({ phone: "920012345", whatsapp: null, district: null, hours: "يومياً 4 م – 11 م" });
  });

  it("tells the owner whether the offer is scheduled, unseen (no visible fabric under it), live or ended", async () => {
    const s = await store();
    await sf.setOffer(s.userId, offer({ startsOn: day(2), endsOn: day(9) }));
    expect(await sf.getStorefront(s.userId)).toMatchObject({ ok: true, offer: { state: "scheduled" } });
    await sf.setOffer(s.userId, offer());
    expect(await sf.getStorefront(s.userId)).toMatchObject({ ok: true, offer: { state: "unseen" } });
    await fabric(s.userId, "summer");
    expect(await sf.getStorefront(s.userId)).toMatchObject({ ok: true, offer: { state: "live" } });
    await pool.query("update store_offers set starts_on = $2, ends_on = $3 where partner_id = $1", [s.storeId, day(-9), day(-1)]);
    expect(await sf.getStorefront(s.userId)).toMatchObject({ ok: true, offer: { state: "ended" } });
  });

  it("shows the offer to customers only when a visible fabric falls under it", async () => {
    const s = await store();
    await sf.setOffer(s.userId, offer({ scope: "summer" }));
    await fabric(s.userId, "winter");
    await fabric(s.userId, "summer", false);
    expect((await cat.getPublicStore(s.storeId))!.offer).toBeNull();
    expect((await listPublicStores()).find((x) => x.id === s.storeId)!.offer).toBeNull();
    await fabric(s.userId, "summer");
    expect((await cat.getPublicStore(s.storeId))!.offer).toMatchObject({ percent: 20 });
    expect((await listPublicStores()).find((x) => x.id === s.storeId)!.offer).toEqual({ title: "تخفيضات الصيف", percent: 20 });
  });
});
