import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { pool } from "@/db/client";
import { audit } from "./audit";
import { approvedStore, isFail, MAX_PHOTO_BYTES, notFound, UUID, type Fail, type Season } from "./catalog";
import { config } from "./config";
import { toAsciiDigits } from "./digits";
import { sniffMime, type UploadedFile } from "./files";
import { stripImageMetadata } from "./image-meta";

/** Store front (Project A): contact details, banner/logo/gallery photos and one dated discount offer. */

export type MediaKind = "banner" | "logo" | "gallery";
export type StoreMedia = { id: string; kind: MediaKind; url: string };
export type StoreProfile = { contactPhone: string | null; whatsapp: string | null; district: string | null; hours: string | null };
export type ProfileInput = { contactPhone?: string; whatsapp?: string; district?: string; hours?: string };
export type OfferScope = "all" | "summer" | "winter";
/** scheduled: starts after today; unseen: within its dates but no visible fabric falls under it;
 *  live: customers see it today; ended: its last day has passed (Riyadh dates). */
export type OfferState = "scheduled" | "unseen" | "live" | "ended";
export type StoreOffer = { title: string; percent: number; scope: OfferScope; startsOn: string; endsOn: string; state: OfferState };
export type OfferInput = { title: string; percent: string; scope: OfferScope; startsOn: string; endsOn: string };
export type PublicStorefront = {
  bannerUrl: string | null;
  logoUrl: string | null;
  gallery: string[];
  contact: { phone: string | null; whatsapp: string | null; district: string | null; hours: string | null };
  offer: { title: string; percent: number; scope: OfferScope; endsOn: string } | null;
};

const KINDS: MediaKind[] = ["banner", "logo", "gallery"];
const SCOPES: OfferScope[] = ["all", "summer", "winter"];
const MAX_GALLERY = 8;
const CONTACT = /^(05\d{8}|01\d{8}|9200\d{5}|800\d{7})$/;
const WHATSAPP = /^05\d{8}$/;
const TODAY = "(now() at time zone 'Asia/Riyadh')::date";
/** SQL condition on offer row `o`: the store has a visible fabric (active, with a photo) the offer discounts. */
export const OFFER_COVERS_A_FABRIC = `exists (select 1 from fabrics f where f.partner_id = o.partner_id and f.active
  and (o.scope = 'all' or f.season::text = o.scope::text)
  and exists (select 1 from fabric_photos ph where ph.fabric_id = f.id))`;
/** SQL condition on offer row `o`: customers see it today. */
export const OFFER_IS_LIVE = `o.starts_on <= ${TODAY} and o.ends_on >= ${TODAY} and ${OFFER_COVERS_A_FABRIC}`;

export function storeMediaDir() {
  return path.resolve(process.cwd(), config().storageDir, "media", "stores");
}
const mediaUrl = (id: string) => `/api/v1/media/store/${id}`;

async function loadMedia(storeId: string): Promise<StoreMedia[]> {
  const r = await pool.query("select id, kind from store_media where partner_id = $1 order by kind, created_at, id", [storeId]);
  return r.rows.map((x) => ({ id: x.id, kind: x.kind, url: mediaUrl(x.id) }));
}

async function loadProfile(storeId: string): Promise<StoreProfile> {
  const r = await pool.query("select contact_phone, whatsapp, district, hours from store_profiles where partner_id = $1", [storeId]);
  const x = r.rows[0];
  return { contactPhone: x?.contact_phone ?? null, whatsapp: x?.whatsapp ?? null, district: x?.district ?? null, hours: x?.hours ?? null };
}

async function loadOffer(storeId: string): Promise<StoreOffer | null> {
  const r = await pool.query(
    `select o.title, o.percent, o.scope, o.starts_on::text, o.ends_on::text,
       case when o.starts_on > ${TODAY} then 'scheduled' when o.ends_on < ${TODAY} then 'ended'
            when ${OFFER_COVERS_A_FABRIC} then 'live' else 'unseen' end as state
     from store_offers o where o.partner_id = $1`,
    [storeId],
  );
  const x = r.rows[0];
  return x ? { title: x.title, percent: x.percent, scope: x.scope, startsOn: x.starts_on, endsOn: x.ends_on, state: x.state } : null;
}

export async function getStorefront(userId: string): Promise<{ ok: true; profile: StoreProfile; media: StoreMedia[]; offer: StoreOffer | null } | Fail> {
  const s = await approvedStore(userId);
  if (isFail(s)) return s;
  return { ok: true, profile: await loadProfile(s.id), media: await loadMedia(s.id), offer: await loadOffer(s.id) };
}

const phoneDigits = (v: string) => toAsciiDigits(v).replace(/[\s-]/g, "");

export async function saveProfile(userId: string, input: ProfileInput): Promise<{ ok: true; profile: StoreProfile } | Fail> {
  const s = await approvedStore(userId);
  if (isFail(s)) return s;
  const e: Record<string, string> = {};
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const contactPhone = phoneDigits(text(input.contactPhone));
  const whatsapp = phoneDigits(text(input.whatsapp));
  const district = text(input.district);
  const hours = text(input.hours);
  if (contactPhone && !CONTACT.test(contactPhone)) e.contactPhone = "اكتب رقماً سعودياً: جوال 05، أو ثابت 01، أو 9200، أو 800.";
  if (whatsapp && !WHATSAPP.test(whatsapp)) e.whatsapp = "رقم واتساب جوال يبدأ بـ 05 ومن 10 أرقام.";
  if (district.length > 40) e.district = "اسم الحي حتى 40 حرفاً.";
  if (hours.length > 60) e.hours = "ساعات العمل حتى 60 حرفاً.";
  if (Object.keys(e).length) return { ok: false, status: 400, error: "راجع الحقول المظللة.", errors: e };
  const v = [contactPhone || null, whatsapp || null, district || null, hours || null];
  await pool.query(
    `insert into store_profiles (partner_id, contact_phone, whatsapp, district, hours) values ($1,$2,$3,$4,$5)
     on conflict (partner_id) do update set contact_phone = $2, whatsapp = $3, district = $4, hours = $5, updated_at = now()`,
    [s.id, ...v],
  );
  await audit({ actorUserId: userId, action: "store.profile.update", entity: "partner", entityId: s.id });
  return { ok: true, profile: await loadProfile(s.id) };
}

async function unlinkKey(key: string) {
  await unlink(path.join(storeMediaDir(), path.basename(key))).catch(() => {});
}

export async function addStoreMedia(userId: string, kind: MediaKind, file: UploadedFile | undefined): Promise<{ ok: true; media: StoreMedia[] } | Fail> {
  const s = await approvedStore(userId);
  if (isFail(s)) return s;
  if (!KINDS.includes(kind)) return { ok: false, status: 400, error: "نوع الصورة غير معروف." };
  if (!file || file.bytes.length === 0) return { ok: false, status: 400, error: "اختر صورة." };
  if (file.bytes.length > MAX_PHOTO_BYTES) return { ok: false, status: 400, error: "حجم الصورة أكبر من 5 م.ب." };
  const mime = sniffMime(file.bytes);
  if (mime !== "image/jpeg" && mime !== "image/png") return { ok: false, status: 400, error: "نقبل صور JPG أو PNG فقط." };
  if (kind === "gallery") {
    const c = await pool.query("select count(*)::int as n from store_media where partner_id = $1 and kind = 'gallery'", [s.id]);
    if (c.rows[0].n >= MAX_GALLERY) return { ok: false, status: 400, error: `الحد ${MAX_GALLERY} صور في المعرض.` };
  }
  const clean = stripImageMetadata(file.bytes);
  if (!clean) return { ok: false, status: 400, error: "تعذّرت قراءة الصورة. جرّب صورة أخرى." };
  const key = `${randomUUID()}.${mime === "image/png" ? "png" : "jpg"}`;
  await mkdir(storeMediaDir(), { recursive: true });
  await writeFile(path.join(storeMediaDir(), key), clean, { mode: 0o600 });
  // Banner and logo are single: the new one replaces the old row and its file.
  const old = kind === "gallery" ? { rows: [] } : await pool.query("delete from store_media where partner_id = $1 and kind = $2 returning storage_key", [s.id, kind]);
  const r = await pool.query("insert into store_media (partner_id, kind, storage_key, mime, size) values ($1,$2,$3,$4,$5) returning id", [s.id, kind, key, mime, clean.length]);
  for (const o of old.rows) await unlinkKey(o.storage_key);
  await audit({ actorUserId: userId, action: "store.media.add", entity: "partner", entityId: s.id, meta: { kind, mediaId: r.rows[0].id } });
  return { ok: true, media: await loadMedia(s.id) };
}

export async function removeStoreMedia(userId: string, mediaId: string): Promise<{ ok: true; media: StoreMedia[] } | Fail> {
  const s = await approvedStore(userId);
  if (isFail(s)) return s;
  if (!UUID.test(mediaId)) return notFound;
  const r = await pool.query("delete from store_media where id = $1 and partner_id = $2 returning storage_key, kind", [mediaId, s.id]);
  if (!r.rowCount) return notFound;
  await unlinkKey(r.rows[0].storage_key);
  await audit({ actorUserId: userId, action: "store.media.remove", entity: "partner", entityId: s.id, meta: { kind: r.rows[0].kind, mediaId } });
  return { ok: true, media: await loadMedia(s.id) };
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
function validDate(v: string): boolean {
  const m = DATE.exec(v);
  if (!m) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export async function setOffer(userId: string, input: OfferInput): Promise<{ ok: true; offer: StoreOffer } | Fail> {
  const s = await approvedStore(userId);
  if (isFail(s)) return s;
  const e: Record<string, string> = {};
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const pctText = toAsciiDigits(String(input.percent ?? "")).trim();
  const percent = /^\d{1,2}$/.test(pctText) ? Number(pctText) : NaN;
  const startsOn = toAsciiDigits(String(input.startsOn ?? "")).trim();
  const endsOn = toAsciiDigits(String(input.endsOn ?? "")).trim();
  if (title.length < 2 || title.length > 40) e.title = "اكتب عنوان العرض (من 2 إلى 40 حرفاً).";
  if (!(percent >= 1 && percent <= 70)) e.percent = "نسبة الخصم من 1 إلى 70.";
  if (!SCOPES.includes(input.scope)) e.scope = "اختر الأقمشة المشمولة.";
  if (!validDate(startsOn)) e.startsOn = "اكتب تاريخ البداية YYYY-MM-DD.";
  if (!validDate(endsOn)) e.endsOn = "اكتب تاريخ النهاية YYYY-MM-DD.";
  if (!e.startsOn && !e.endsOn) {
    const today = (await pool.query(`select ${TODAY}::text as d`)).rows[0].d as string;
    if (endsOn < startsOn) e.endsOn = "تاريخ النهاية بعد تاريخ البداية.";
    else if (endsOn < today) e.endsOn = "تاريخ النهاية مضى.";
  }
  if (Object.keys(e).length) return { ok: false, status: 400, error: "راجع حقول العرض.", errors: e };
  await pool.query(
    `insert into store_offers (partner_id, title, percent, scope, starts_on, ends_on) values ($1,$2,$3,$4,$5,$6)
     on conflict (partner_id) do update set title = $2, percent = $3, scope = $4, starts_on = $5, ends_on = $6, created_at = now()`,
    [s.id, title, percent, input.scope, startsOn, endsOn],
  );
  await audit({ actorUserId: userId, action: "store.offer.set", entity: "partner", entityId: s.id, meta: { percent, scope: input.scope, startsOn, endsOn } });
  return { ok: true, offer: (await loadOffer(s.id))! };
}

export async function clearOffer(userId: string): Promise<{ ok: true } | Fail> {
  const s = await approvedStore(userId);
  if (isFail(s)) return s;
  const r = await pool.query("delete from store_offers where partner_id = $1", [s.id]);
  if (r.rowCount) await audit({ actorUserId: userId, action: "store.offer.clear", entity: "partner", entityId: s.id });
  return { ok: true };
}

/** Price after the store's offer, or null when no offer covers this fabric's season. Halalas, rounded half up. */
export function salePrice(price: number, offer: { percent: number; scope: OfferScope } | null, season: Season): number | null {
  if (!offer) return null;
  if (offer.scope !== "all" && offer.scope !== season) return null;
  return Math.round((price * (100 - offer.percent)) / 100);
}

/** The offer visitors see today: between its dates and discounting at least one visible fabric (approved stores only — callers check). */
export async function liveOffer(storeId: string): Promise<PublicStorefront["offer"]> {
  const r = await pool.query(
    `select o.title, o.percent, o.scope, o.ends_on::text from store_offers o where o.partner_id = $1 and ${OFFER_IS_LIVE}`,
    [storeId],
  );
  const x = r.rows[0];
  return x ? { title: x.title, percent: x.percent, scope: x.scope, endsOn: x.ends_on } : null;
}

export async function publicStorefront(storeId: string): Promise<PublicStorefront | null> {
  if (!UUID.test(storeId)) return null;
  const p = await pool.query("select 1 from partners where id = $1 and status = 'approved'", [storeId]);
  if (!p.rowCount) return null;
  const media = await loadMedia(storeId);
  const profile = await loadProfile(storeId);
  return {
    bannerUrl: media.find((m) => m.kind === "banner")?.url ?? null,
    logoUrl: media.find((m) => m.kind === "logo")?.url ?? null,
    gallery: media.filter((m) => m.kind === "gallery").map((m) => m.url),
    contact: { phone: profile.contactPhone, whatsapp: profile.whatsapp, district: profile.district, hours: profile.hours },
    offer: await liveOffer(storeId),
  };
}

/** A store photo, only while its store is approved; a missing file reads as not found. */
export async function readStoreMedia(mediaId: string): Promise<{ bytes: Buffer; mime: string } | null> {
  if (!UUID.test(mediaId)) return null;
  const r = await pool.query(
    "select m.storage_key, m.mime from store_media m join partners p on p.id = m.partner_id where m.id = $1 and p.status = 'approved'",
    [mediaId],
  );
  const x = r.rows[0];
  if (!x) return null;
  try {
    return { bytes: await readFile(path.join(storeMediaDir(), path.basename(x.storage_key))), mime: x.mime };
  } catch {
    return null;
  }
}
