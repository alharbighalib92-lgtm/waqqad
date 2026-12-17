import { describe, it, expect, beforeEach } from "vitest";
import { pool } from "@/db/client";
import * as api from "@/server/api-v1";
import { issueSessionToken } from "@/server/session-core";
import { resetDb, makeUser } from "../helpers";

const URL_ = "http://api.test/api/v1/x";
function req(body?: unknown, token?: string) {
  const h = new Headers();
  if (token) h.set("authorization", `Bearer ${token}`);
  if (body instanceof FormData) return new Request(URL_, { method: "POST", body, headers: h });
  if (body !== undefined) h.set("content-type", "application/json");
  return new Request(URL_, { method: body === undefined ? "GET" : "POST", body: body === undefined ? undefined : JSON.stringify(body), headers: h });
}
const json = async (r: Response) => r.json() as Promise<Record<string, any>>;
const JPEG = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46, 0xff, 0xda, 0x00, 0x02, 0x11, 0xff, 0xd9])], "f.jpg", { type: "image/jpeg" });

let n = 0;
async function storeToken(status = "approved") {
  n++;
  const userId = await makeUser("partner", `+96656${String(1000000 + n)}`);
  const r = await pool.query(
    `insert into partners (owner_user_id, trade_name, owner_name, cr_number, cr_expiry, national_address, city, iban, bank_name, store_description, status, terms_accepted_at)
     values ($1, $2, 'مالك', $3, '2030-01-01', 'RRRD2929', 'الرياض', 'SA0380000000608010167519', 'مصرف الراجحي', 'تفصيل ثياب رجالية', $4, now()) returning id`,
    [userId, `متجر ${n}`, String(1020000000 + n), status],
  );
  return { token: await issueSessionToken(userId, "partner"), storeId: r.rows[0].id as string };
}

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" });
const photoForm = (kind: string) => {
  const fd = new FormData();
  fd.set("kind", kind);
  fd.set("file", JPEG());
  return fd;
};

describe("API v1 store front", () => {
  beforeEach(resetDb);

  it("sets up the store front from the partner app and shows it on the list and the store page", async () => {
    const s = await storeToken();
    for (const kind of ["banner", "logo", "gallery"]) expect((await api.apiStoreFrontMedia(req(photoForm(kind), s.token))).status).toBe(201);
    const prof = await api.apiStoreFrontProfile(req({ contactPhone: "0551234567", whatsapp: "", district: "حي الملقا", hours: "" }, s.token));
    expect(prof.status).toBe(200);
    expect((await json(prof)).profile.contactPhone).toBe("0551234567");
    const badOffer = await api.apiStoreFrontOffer(req({ title: "عرض", percent: "90", scope: "summer", startsOn: day(0), endsOn: day(3) }, s.token));
    expect(badOffer.status).toBe(400);
    expect((await json(badOffer)).errors.percent).toBeTruthy();
    expect((await api.apiStoreFrontOffer(req({ title: "تخفيضات الصيف", percent: "20", scope: "summer", startsOn: day(0), endsOn: day(3) }, s.token))).status).toBe(200);

    // Two fabrics with photos, both visible: only the summer one is discounted.
    for (const [name, season] of [["صيفي ناعم", "summer"], ["صوف", "winter"]]) {
      const c = await json(await api.apiStoreFabricCreate(req({ name, season, color: "أبيض", material: "قطن", price: "250" }, s.token)));
      const fd = new FormData();
      fd.set("file", JPEG());
      await api.apiStoreFabricPhoto(req(fd, s.token), c.fabric.id);
      await api.apiStoreFabricUpdate(req({ name, season, color: "أبيض", material: "قطن", price: "250", active: true }, s.token), c.fabric.id);
    }

    const front = await json(await api.apiStoreFront(req(undefined, s.token)));
    expect(front.media.map((m: { kind: string }) => m.kind).sort()).toEqual(["banner", "gallery", "logo"]);
    expect(front.offer).toMatchObject({ percent: 20, scope: "summer" });

    const list = await json(await api.apiStores(req()));
    expect(list.stores[0]).toMatchObject({ id: s.storeId, offer: { title: "تخفيضات الصيف", percent: 20 } });
    expect(list.stores[0].bannerUrl).toMatch(/^\/api\/v1\/media\/store\//);
    expect(list.stores[0].logoUrl).toMatch(/^\/api\/v1\/media\/store\//);

    const page = await json(await api.apiPublicStore(req(), s.storeId));
    expect(page.store.contact).toEqual({ phone: "0551234567", whatsapp: null, district: "حي الملقا", hours: null });
    expect(page.store.gallery).toHaveLength(1);
    expect(page.offer).toMatchObject({ percent: 20, endsOn: day(3) });
    const prices = Object.fromEntries(page.fabrics.map((f: { name: string; salePrice: number | null }) => [f.name, f.salePrice]));
    expect(prices).toEqual({ "صيفي ناعم": 20000, "صوف": null });

    const media = await api.apiStoreMedia(req(), page.store.bannerUrl.split("/").pop());
    expect(media.status).toBe(200);
    expect(media.headers.get("content-type")).toBe("image/jpeg");
    expect(media.headers.get("x-content-type-options")).toBe("nosniff");

    const del = await api.apiStoreFrontMediaDelete(req({}, s.token), front.media.find((m: { kind: string }) => m.kind === "gallery").id);
    expect((await json(del)).media).toHaveLength(2);
    expect((await api.apiStoreFrontOfferDelete(req({}, s.token))).status).toBe(200);
    expect((await json(await api.apiPublicStore(req(), s.storeId))).offer).toBeNull();

    await pool.query("update partners set status = 'suspended' where id = $1", [s.storeId]);
    expect((await api.apiStoreMedia(req(), page.store.bannerUrl.split("/").pop())).status).toBe(404);
    expect((await json(await api.apiStores(req()))).stores).toEqual([]);
  });

  it("refuses the store front to other sessions and unknown photo kinds", async () => {
    const customer = await makeUser("customer", "+966551112233");
    const ct = await issueSessionToken(customer, "customer");
    expect((await api.apiStoreFront(req(undefined, ct))).status).toBe(401);
    expect((await api.apiStoreFront(req())).status).toBe(401);
    const s = await storeToken();
    expect((await api.apiStoreFrontMedia(req(photoForm("poster"), s.token))).status).toBe(400);
    const pending = await storeToken("pending");
    expect((await api.apiStoreFront(req(undefined, pending.token))).status).toBe(403);
  });
});
