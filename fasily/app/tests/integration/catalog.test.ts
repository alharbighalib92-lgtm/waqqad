import { describe, it, expect, beforeEach } from "vitest";
import { pool } from "@/db/client";
import * as cat from "@/server/catalog";
import { DESIGN_OPTIONS } from "@/server/design-options";
import { resetDb, makeUser, PDF } from "../helpers";

let n = 0;
/** An approved (or other status) store owned by a fresh partner user. */
async function store(status: "approved" | "pending" | "suspended" = "approved") {
  n++;
  const userId = await makeUser("partner", `+96655${String(1000000 + n)}`);
  const r = await pool.query(
    `insert into partners (owner_user_id, trade_name, owner_name, cr_number, cr_expiry, national_address, city, iban, bank_name, store_description, status, terms_accepted_at)
     values ($1, $2, 'مالك', $3, '2030-01-01', 'RRRD2929', 'الرياض', 'SA0380000000608010167519', 'مصرف الراجحي', 'تفصيل ثياب رجالية', $4, now()) returning id`,
    [userId, `متجر ${n}`, String(1010000000 + n), status],
  );
  return { userId, storeId: r.rows[0].id as string };
}

const JPEG = () => ({ name: "f.jpg", type: "image/jpeg", bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x0c, ...Buffer.from("Exif\0\0GPS!"), 0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]) });
const fabric = { name: "قطن ياباني", season: "summer", color: "أبيض", material: "قطن", price: "180" } as const;

describe("store catalogue", () => {
  beforeEach(resetDb);

  it("parses riyal prices, including Arabic digits, into halalas", () => {
    expect(cat.parseRiyals("180")).toBe(18000);
    expect(cat.parseRiyals("١٨٠٫٥")).toBe(18050);
    expect(cat.parseRiyals(" 99.99 ")).toBe(9999);
    for (const bad of ["180.555", "-5", "abc", "", "1e3"]) expect(cat.parseRiyals(bad)).toBeNull();
  });

  it("lets an approved store add a fabric, hidden until it has a photo", async () => {
    const s = await store();
    const r = await cat.createFabric(s.userId, fabric);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fabric).toMatchObject({ name: "قطن ياباني", season: "summer", price: 18000, active: false, photos: [] });
    const show = await cat.updateFabric(s.userId, r.fabric.id, { ...fabric, active: true });
    expect(show).toMatchObject({ ok: false, status: 400 });
    expect(await cat.addFabricPhoto(s.userId, r.fabric.id, JPEG())).toMatchObject({ ok: true });
    expect(await cat.updateFabric(s.userId, r.fabric.id, { ...fabric, price: "200", active: true })).toMatchObject({ ok: true, fabric: { active: true, price: 20000 } });
    const log = await pool.query("select action, meta from audit_logs where actor_user_id = $1 order by id", [s.userId]);
    expect(log.rows.map((x) => x.action)).toEqual(["catalog.fabric.create", "catalog.photo.add", "catalog.fabric.update"]);
    expect(log.rows[2].meta).toMatchObject({ oldPrice: 18000, newPrice: 20000 });
  });

  it("validates fabric fields with Arabic messages", async () => {
    const s = await store();
    const r = await cat.createFabric(s.userId, { name: "", season: "spring" as never, color: "", material: "", price: "0" });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errors ?? {}).sort()).toEqual(["color", "material", "name", "price", "season"]);
  });

  it("refuses the catalogue to stores that are not approved", async () => {
    const p = await store("pending");
    expect(await cat.createFabric(p.userId, fabric)).toMatchObject({ ok: false, status: 403 });
    expect(await cat.getCatalogForPartner(p.userId)).toMatchObject({ ok: false, status: 403 });
  });

  it("never lets one store touch another store's fabric or photo", async () => {
    const a = await store();
    const b = await store();
    const f = await cat.createFabric(a.userId, fabric);
    if (!f.ok) throw new Error("setup");
    const ph = await cat.addFabricPhoto(a.userId, f.fabric.id, JPEG());
    if (!ph.ok) throw new Error("setup");
    const photoId = ph.fabric.photos[0].id;
    expect(await cat.updateFabric(b.userId, f.fabric.id, { ...fabric, price: "1" })).toMatchObject({ ok: false, status: 404 });
    expect(await cat.addFabricPhoto(b.userId, f.fabric.id, JPEG())).toMatchObject({ ok: false, status: 404 });
    expect(await cat.removeFabricPhoto(b.userId, f.fabric.id, photoId)).toMatchObject({ ok: false, status: 404 });
    expect(await cat.deleteFabric(b.userId, f.fabric.id)).toMatchObject({ ok: false, status: 404 });
    const still = await pool.query("select price_halalas from fabrics where id = $1", [f.fabric.id]);
    expect(still.rows[0].price_halalas).toBe(18000);
  });

  it("accepts only JPEG or PNG photos up to 5 MB and at most 4, stored without EXIF", async () => {
    const s = await store();
    const f = await cat.createFabric(s.userId, fabric);
    if (!f.ok) throw new Error("setup");
    expect(await cat.addFabricPhoto(s.userId, f.fabric.id, PDF())).toMatchObject({ ok: false, status: 400 });
    const big = { ...JPEG(), bytes: Buffer.concat([JPEG().bytes, Buffer.alloc(5 * 1024 * 1024)]) };
    expect(await cat.addFabricPhoto(s.userId, f.fabric.id, big)).toMatchObject({ ok: false, status: 400 });
    let last;
    for (let i = 0; i < 4; i++) last = await cat.addFabricPhoto(s.userId, f.fabric.id, JPEG());
    expect(last).toMatchObject({ ok: true });
    expect(await cat.addFabricPhoto(s.userId, f.fabric.id, JPEG())).toMatchObject({ ok: false, status: 400 });
    if (!last?.ok) return;
    const served = await cat.readFabricPhoto(last.fabric.photos[0].id);
    expect(served?.mime).toBe("image/jpeg");
    expect(served!.bytes.toString("latin1")).not.toContain("GPS");
  });

  it("will not remove the last photo of a visible fabric", async () => {
    const s = await store();
    const f = await cat.createFabric(s.userId, fabric);
    if (!f.ok) throw new Error("setup");
    const ph = await cat.addFabricPhoto(s.userId, f.fabric.id, JPEG());
    if (!ph.ok) throw new Error("setup");
    await cat.updateFabric(s.userId, f.fabric.id, { ...fabric, active: true });
    expect(await cat.removeFabricPhoto(s.userId, f.fabric.id, ph.fabric.photos[0].id)).toMatchObject({ ok: false, status: 400 });
  });

  it("stores the options a store offers, with extra prices, from the platform list only", async () => {
    const s = await store();
    expect(DESIGN_OPTIONS.filter((o) => o.part === "chest")).toHaveLength(12);
    expect(DESIGN_OPTIONS.filter((o) => o.part === "pocket")).toHaveLength(8);
    expect(DESIGN_OPTIONS.find((o) => o.code === "chest_triangle_zip_hidden")?.name).toBe("مثلث سحاب مخفي");
    expect(await cat.setStoreOptions(s.userId, [{ code: "not_real", extra: "0" }])).toMatchObject({ ok: false, status: 400 });
    expect(await cat.setStoreOptions(s.userId, [{ code: "sleeve_cuff", extra: "-1" }])).toMatchObject({ ok: false, status: 400 });
    expect(await cat.setStoreOptions(s.userId, [{ code: "collar_regular", extra: "0" }, { code: "sleeve_cuff", extra: "15" }])).toMatchObject({ ok: true });
    const c = await cat.getCatalogForPartner(s.userId);
    if (!c.ok) throw new Error("catalog");
    expect(c.options.filter((o) => o.offered).map((o) => [o.code, o.extra])).toEqual([["collar_regular", 0], ["sleeve_cuff", 1500]]);
  });

  it("shows visitors only an approved store's visible fabrics that have photos", async () => {
    const s = await store();
    const shown = await cat.createFabric(s.userId, fabric);
    const hidden = await cat.createFabric(s.userId, { ...fabric, name: "مخفي" });
    const noPhoto = await cat.createFabric(s.userId, { ...fabric, name: "بلا صورة" });
    if (!shown.ok || !hidden.ok || !noPhoto.ok) throw new Error("setup");
    await cat.addFabricPhoto(s.userId, shown.fabric.id, JPEG());
    await cat.addFabricPhoto(s.userId, hidden.fabric.id, JPEG());
    await cat.updateFabric(s.userId, shown.fabric.id, { ...fabric, active: true });
    await cat.setStoreOptions(s.userId, [{ code: "pocket_round_pen", extra: "10" }]);
    const pub = await cat.getPublicStore(s.storeId);
    expect(pub?.fabrics.map((f) => f.name)).toEqual(["قطن ياباني"]);
    expect(pub?.options).toEqual([{ code: "pocket_round_pen", part: "pocket", name: "دائري جيب قلم", extra: 1000 }]);
    expect(JSON.stringify(pub)).not.toMatch(/SA03|iban/i);
  });

  it("hides a suspended store's page and photos at once", async () => {
    const s = await store();
    const f = await cat.createFabric(s.userId, fabric);
    if (!f.ok) throw new Error("setup");
    const ph = await cat.addFabricPhoto(s.userId, f.fabric.id, JPEG());
    if (!ph.ok) throw new Error("setup");
    await cat.updateFabric(s.userId, f.fabric.id, { ...fabric, active: true });
    await pool.query("update partners set status = 'suspended' where id = $1", [s.storeId]);
    expect(await cat.getPublicStore(s.storeId)).toBeNull();
    expect(await cat.readFabricPhoto(ph.fabric.photos[0].id)).toBeNull();
    expect(await cat.getPublicStore("not-a-uuid")).toBeNull();
  });
});
