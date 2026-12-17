import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { pool } from "@/db/client";
import { audit } from "./audit";
import { config } from "./config";
import { toAsciiDigits } from "./digits";
import { sniffMime, type UploadedFile } from "./files";
import { stripImageMetadata } from "./image-meta";
import { DESIGN_OPTIONS, OPTION_BY_CODE, type OptionPart } from "./design-options";
import { publicStorefront, salePrice, type PublicStorefront } from "./storefront";

/** Store catalogue: fabrics with photos and a full-thobe price (D33), and the tailoring options a store offers. */

export type Season = "summer" | "winter" | "all";
export type FabricInput = { name: string; season: Season; color: string; material: string; price: string; active?: boolean };
export type Fabric = {
  id: string;
  name: string;
  season: Season;
  color: string;
  material: string;
  price: number;
  active: boolean;
  photos: { id: string; url: string }[];
};
export type Fail = { ok: false; status: 400 | 403 | 404; error: string; errors?: Record<string, string> };

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_PHOTOS = 4;
const PRICE_MIN = 100; // 1 SAR
const PRICE_MAX = 1_000_000; // 10,000 SAR
const EXTRA_MAX = 100_000; // 1,000 SAR
const SEASONS: Season[] = ["summer", "winter", "all"];
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const notFound: Fail = { ok: false, status: 404, error: "غير موجود." };

/** "180", "180.5", "١٨٠٫٥" → halalas; anything else (negatives, 3 decimals, words) → null. */
export function parseRiyals(input: string): number | null {
  const s = toAsciiDigits(String(input ?? "")).replace("٫", ".").trim();
  const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

function mediaDir() {
  return path.resolve(process.cwd(), config().storageDir, "media", "fabrics");
}

/** The caller's store, only if approved: the catalogue is closed to every other status (D4). */
export async function approvedStore(userId: string): Promise<{ id: string } | Fail> {
  const r = await pool.query("select id, status from partners where owner_user_id = $1", [userId]);
  const p = r.rows[0];
  if (!p) return notFound;
  if (p.status !== "approved") return { ok: false, status: 403, error: "يُفتح المتجر بعد اعتماده." };
  return { id: p.id };
}
export const isFail = (x: unknown): x is Fail => typeof x === "object" && x !== null && (x as Fail).ok === false;

async function loadFabrics(where: string, args: unknown[]): Promise<Fabric[]> {
  const f = await pool.query(
    `select id, name, season, color, material, price_halalas, active from fabrics where ${where} order by created_at desc, id`,
    args,
  );
  if (!f.rows.length) return [];
  const ph = await pool.query("select id, fabric_id from fabric_photos where fabric_id = any($1) order by created_at, id", [f.rows.map((x) => x.id)]);
  return f.rows.map((x) => ({
    id: x.id,
    name: x.name,
    season: x.season,
    color: x.color,
    material: x.material,
    price: x.price_halalas,
    active: x.active,
    photos: ph.rows.filter((p) => p.fabric_id === x.id).map((p) => ({ id: p.id, url: `/api/v1/media/fabric/${p.id}` })),
  }));
}

async function ownFabric(storeId: string, fabricId: string): Promise<Fabric | null> {
  if (!UUID.test(fabricId)) return null;
  return (await loadFabrics("id = $1 and partner_id = $2", [fabricId, storeId]))[0] ?? null;
}

function validate(input: FabricInput): { errors: Record<string, string>; price: number | null } {
  const e: Record<string, string> = {};
  const len = (v: unknown, min: number, max: number) => typeof v === "string" && v.trim().length >= min && v.trim().length <= max;
  if (!len(input.name, 2, 60)) e.name = "اكتب اسم القماش (من 2 إلى 60 حرفاً).";
  if (!SEASONS.includes(input.season)) e.season = "اختر الموسم.";
  if (!len(input.color, 1, 30)) e.color = "اكتب اللون.";
  if (!len(input.material, 1, 40)) e.material = "اكتب نوع القماش.";
  const price = parseRiyals(input.price);
  if (price === null || price < PRICE_MIN || price > PRICE_MAX) e.price = "اكتب سعر الثوب بالريال، من 1 إلى 10,000، وبحد أقصى رقمين بعد الفاصلة.";
  return { errors: e, price };
}

export async function getCatalogForPartner(userId: string) {
  const s = await approvedStore(userId);
  if (isFail(s)) return s;
  const o = await pool.query("select option_code, extra_halalas from store_options where partner_id = $1", [s.id]);
  const chosen = new Map(o.rows.map((x) => [x.option_code as string, x.extra_halalas as number]));
  return {
    ok: true as const,
    fabrics: await loadFabrics("partner_id = $1", [s.id]),
    options: DESIGN_OPTIONS.map((d) => ({ ...d, offered: chosen.has(d.code), extra: chosen.get(d.code) ?? 0 })),
  };
}

export async function createFabric(userId: string, input: FabricInput): Promise<{ ok: true; fabric: Fabric } | Fail> {
  const s = await approvedStore(userId);
  if (isFail(s)) return s;
  const { errors, price } = validate(input);
  if (Object.keys(errors).length) return { ok: false, status: 400, error: "راجع الحقول المظللة.", errors };
  const r = await pool.query(
    "insert into fabrics (partner_id, name, season, color, material, price_halalas) values ($1,$2,$3,$4,$5,$6) returning id",
    [s.id, input.name.trim(), input.season, input.color.trim(), input.material.trim(), price],
  );
  await audit({ actorUserId: userId, action: "catalog.fabric.create", entity: "fabric", entityId: r.rows[0].id, meta: { price } });
  return { ok: true, fabric: (await ownFabric(s.id, r.rows[0].id))! };
}

export async function updateFabric(userId: string, fabricId: string, input: FabricInput): Promise<{ ok: true; fabric: Fabric } | Fail> {
  const s = await approvedStore(userId);
  if (isFail(s)) return s;
  const current = await ownFabric(s.id, fabricId);
  if (!current) return notFound;
  const { errors, price } = validate(input);
  const active = input.active ?? current.active;
  if (active && current.photos.length === 0) errors.active = "أضف صورة واحدة على الأقل قبل إظهار القماش للعملاء.";
  if (Object.keys(errors).length) return { ok: false, status: 400, error: errors.active ?? "راجع الحقول المظللة.", errors };
  await pool.query(
    "update fabrics set name=$1, season=$2, color=$3, material=$4, price_halalas=$5, active=$6, updated_at=now() where id=$7",
    [input.name.trim(), input.season, input.color.trim(), input.material.trim(), price, active, fabricId],
  );
  await audit({ actorUserId: userId, action: "catalog.fabric.update", entity: "fabric", entityId: fabricId, meta: { oldPrice: current.price, newPrice: price, active } });
  return { ok: true, fabric: (await ownFabric(s.id, fabricId))! };
}

export async function deleteFabric(userId: string, fabricId: string): Promise<{ ok: true } | Fail> {
  const s = await approvedStore(userId);
  if (isFail(s)) return s;
  if (!(await ownFabric(s.id, fabricId))) return notFound;
  const keys = await pool.query("select storage_key from fabric_photos where fabric_id = $1", [fabricId]);
  await pool.query("delete from fabrics where id = $1", [fabricId]);
  for (const k of keys.rows) await unlink(path.join(mediaDir(), path.basename(k.storage_key))).catch(() => {});
  await audit({ actorUserId: userId, action: "catalog.fabric.delete", entity: "fabric", entityId: fabricId });
  return { ok: true };
}

export async function addFabricPhoto(userId: string, fabricId: string, file: UploadedFile | undefined): Promise<{ ok: true; fabric: Fabric } | Fail> {
  const s = await approvedStore(userId);
  if (isFail(s)) return s;
  const f = await ownFabric(s.id, fabricId);
  if (!f) return notFound;
  if (f.photos.length >= MAX_PHOTOS) return { ok: false, status: 400, error: `الحد ${MAX_PHOTOS} صور لكل قماش.` };
  if (!file || file.bytes.length === 0) return { ok: false, status: 400, error: "اختر صورة." };
  if (file.bytes.length > MAX_PHOTO_BYTES) return { ok: false, status: 400, error: "حجم الصورة أكبر من 5 م.ب." };
  const mime = sniffMime(file.bytes);
  if (mime !== "image/jpeg" && mime !== "image/png") return { ok: false, status: 400, error: "نقبل صور JPG أو PNG فقط." };
  const clean = stripImageMetadata(file.bytes);
  if (!clean) return { ok: false, status: 400, error: "تعذّرت قراءة الصورة. جرّب صورة أخرى." };
  const key = `${randomUUID()}.${mime === "image/png" ? "png" : "jpg"}`;
  await mkdir(mediaDir(), { recursive: true });
  await writeFile(path.join(mediaDir(), key), clean, { mode: 0o600 });
  const r = await pool.query("insert into fabric_photos (fabric_id, storage_key, mime, size) values ($1,$2,$3,$4) returning id", [fabricId, key, mime, clean.length]);
  await audit({ actorUserId: userId, action: "catalog.photo.add", entity: "fabric", entityId: fabricId, meta: { photoId: r.rows[0].id } });
  return { ok: true, fabric: (await ownFabric(s.id, fabricId))! };
}

export async function removeFabricPhoto(userId: string, fabricId: string, photoId: string): Promise<{ ok: true; fabric: Fabric } | Fail> {
  const s = await approvedStore(userId);
  if (isFail(s)) return s;
  const f = await ownFabric(s.id, fabricId);
  if (!f || !f.photos.some((p) => p.id === photoId)) return notFound;
  if (f.active && f.photos.length === 1) return { ok: false, status: 400, error: "هذه آخر صورة لقماش ظاهر للعملاء. أضف صورة أخرى أو أخفِ القماش أولاً." };
  const r = await pool.query("delete from fabric_photos where id = $1 and fabric_id = $2 returning storage_key", [photoId, fabricId]);
  await unlink(path.join(mediaDir(), path.basename(r.rows[0].storage_key))).catch(() => {});
  await audit({ actorUserId: userId, action: "catalog.photo.remove", entity: "fabric", entityId: fabricId, meta: { photoId } });
  return { ok: true, fabric: (await ownFabric(s.id, fabricId))! };
}

/** Replaces the store's offered options. Codes must come from the platform list; extras 0–1,000 SAR. */
export async function setStoreOptions(userId: string, list: { code: string; extra: string }[]): Promise<{ ok: true } | Fail> {
  const s = await approvedStore(userId);
  if (isFail(s)) return s;
  if (!Array.isArray(list)) return { ok: false, status: 400, error: "طلب غير صالح." };
  const rows: [string, number][] = [];
  for (const item of list) {
    if (!item || !OPTION_BY_CODE.has(item.code)) return { ok: false, status: 400, error: "خيار غير معروف." };
    const extra = parseRiyals(item.extra || "0");
    if (extra === null || extra > EXTRA_MAX) return { ok: false, status: 400, error: `السعر الإضافي لـ «${OPTION_BY_CODE.get(item.code)!.name}» من 0 إلى 1,000 ريال.` };
    rows.push([item.code, extra]);
  }
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("delete from store_options where partner_id = $1", [s.id]);
    for (const [code, extra] of rows) await c.query("insert into store_options (partner_id, option_code, extra_halalas) values ($1,$2,$3)", [s.id, code, extra]);
    await audit({ actorUserId: userId, action: "catalog.options.set", entity: "partner", entityId: s.id, meta: { options: Object.fromEntries(rows) } }, c);
    await c.query("commit");
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
  return { ok: true };
}

export type PublicStorePage = {
  store: { id: string; tradeName: string; city: string; description: string } & Omit<PublicStorefront, "offer">;
  offer: PublicStorefront["offer"];
  fabrics: (Fabric & { salePrice: number | null })[];
  options: { code: string; part: OptionPart; name: string; extra: number }[];
};

/** What visitors see: approved store, its visible fabrics that have photos, and the options it offers. */
export async function getPublicStore(storeId: string): Promise<PublicStorePage | null> {
  if (!UUID.test(storeId)) return null;
  const p = await pool.query("select id, trade_name, city, store_description from partners where id = $1 and status = 'approved'", [storeId]);
  const s = p.rows[0];
  if (!s) return null;
  const front = (await publicStorefront(storeId))!;
  const { offer, ...look } = front;
  const fabrics = (await loadFabrics("partner_id = $1 and active", [storeId]))
    .filter((f) => f.photos.length > 0)
    .map((f) => ({ ...f, salePrice: salePrice(f.price, offer, f.season) }));
  const o = await pool.query("select option_code, extra_halalas from store_options where partner_id = $1", [storeId]);
  const extra = new Map(o.rows.map((x) => [x.option_code as string, x.extra_halalas as number]));
  return {
    store: { id: s.id, tradeName: s.trade_name, city: s.city, description: s.store_description, ...look },
    offer,
    fabrics,
    options: DESIGN_OPTIONS.filter((d) => extra.has(d.code)).map((d) => ({ code: d.code, part: d.part, name: d.name, extra: extra.get(d.code)! })),
  };
}

/** A fabric photo, only while its store is approved. */
export async function readFabricPhoto(photoId: string): Promise<{ bytes: Buffer; mime: string } | null> {
  if (!UUID.test(photoId)) return null;
  const r = await pool.query(
    `select ph.storage_key, ph.mime from fabric_photos ph join fabrics f on f.id = ph.fabric_id join partners p on p.id = f.partner_id
     where ph.id = $1 and p.status = 'approved'`,
    [photoId],
  );
  const x = r.rows[0];
  if (!x) return null;
  return { bytes: await readFile(path.join(mediaDir(), path.basename(x.storage_key))), mime: x.mime };
}
