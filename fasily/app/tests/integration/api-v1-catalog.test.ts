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
const fabric = { name: "قطن ياباني", season: "winter", color: "كحلي", material: "صوف", price: "٢٤٠" };

describe("API v1 store catalogue", () => {
  beforeEach(resetDb);

  it("runs the whole catalogue from the partner app and shows it publicly", async () => {
    const s = await storeToken();
    const cat = await api.apiStoreCatalog(req(undefined, s.token));
    expect(cat.status).toBe(200);
    expect((await json(cat)).options).toHaveLength(2 + 12 + 8 + 2);

    const bad = await api.apiStoreFabricCreate(req({ ...fabric, price: "abc" }, s.token));
    expect(bad.status).toBe(400);
    expect((await json(bad)).errors.price).toBeTruthy();

    const created = await api.apiStoreFabricCreate(req(fabric, s.token));
    expect(created.status).toBe(201);
    const { fabric: f } = await json(created);
    expect(f).toMatchObject({ price: 24000, active: false });

    const fd = new FormData();
    fd.set("file", JPEG());
    const up = await api.apiStoreFabricPhoto(req(fd, s.token), f.id);
    expect(up.status).toBe(200);
    const shown = await api.apiStoreFabricUpdate(req({ ...fabric, active: true }, s.token), f.id);
    expect((await json(shown)).fabric.active).toBe(true);
    expect((await api.apiStoreOptions(req({ options: [{ code: "sleeve_cuff", extra: "15" }] }, s.token))).status).toBe(200);

    const pub = await json(await api.apiPublicStore(req(), s.storeId));
    expect(pub.fabrics).toHaveLength(1);
    expect(pub.options).toEqual([{ code: "sleeve_cuff", part: "sleeve", name: "كبك", extra: 1500 }]);
    const photoId = pub.fabrics[0].photos[0].id;
    const media = await api.apiFabricMedia(req(), photoId);
    expect(media.status).toBe(200);
    expect(media.headers.get("content-type")).toBe("image/jpeg");
    expect(media.headers.get("x-content-type-options")).toBe("nosniff");
    expect(media.headers.get("cache-control")).toMatch(/max-age=300/);
    expect(Buffer.from(await media.arrayBuffer()).subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  });

  it("answers other stores, customers and unapproved stores correctly", async () => {
    const a = await storeToken();
    const b = await storeToken();
    const f = (await json(await api.apiStoreFabricCreate(req(fabric, a.token)))).fabric;
    expect((await api.apiStoreFabricUpdate(req({ ...fabric, price: "1" }, b.token), f.id)).status).toBe(404);
    expect((await api.apiStoreFabricDelete(req({}, b.token), f.id)).status).toBe(404);
    const customer = await issueSessionToken(await makeUser("customer", "+966570000001"), "customer");
    expect((await api.apiStoreCatalog(req(undefined, customer))).status).toBe(401);
    const pending = await storeToken("pending");
    expect((await api.apiStoreCatalog(req(undefined, pending.token))).status).toBe(403);
    expect((await api.apiPublicStore(req(), pending.storeId)).status).toBe(404);
    expect((await api.apiFabricMedia(req(), "00000000-0000-4000-8000-000000000000")).status).toBe(404);
    expect((await api.apiStoreOptions(req({ options: "x" }, a.token))).status).toBe(400);
  });

  it("deletes a fabric and its photos", async () => {
    const s = await storeToken();
    const f = (await json(await api.apiStoreFabricCreate(req(fabric, s.token)))).fabric;
    const fd = new FormData();
    fd.set("file", JPEG());
    const photoId = (await json(await api.apiStoreFabricPhoto(req(fd, s.token), f.id))).fabric.photos[0].id;
    expect((await api.apiStoreFabricPhotoDelete(req({}, s.token), f.id, photoId)).status).toBe(200);
    expect((await api.apiStoreFabricDelete(req({}, s.token), f.id)).status).toBe(200);
    expect((await json(await api.apiStoreCatalog(req(undefined, s.token)))).fabrics).toEqual([]);
  });
});
