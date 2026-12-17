/**
 * JSON API for the three mobile apps (D32). Every handler takes a standard Request and returns a Response,
 * so route files stay one line and tests call handlers directly. Auth is `Authorization: Bearer <session token>`,
 * scoped to one portal: a store's token is worthless on the Mufassal or customer endpoints.
 */
import { pool } from "@/db/client";
import { config } from "./config";
import { issueOtp } from "./otp";
import { latestDevCode } from "./sms";
import { normalisePhone } from "./phone";
import { customerExists, getCustomerProfile, loginCustomer, registerCustomer } from "./customers";
import { issueSessionToken, lookupSession, revokeSessionToken, type Portal, type SessionUser } from "./session-core";
import { listPublicStores } from "./partners";
import { applyMufassalFromForm, applyPartnerFromForm, sendApplicantCode } from "./application-forms";
import { startPasswordLogin, finishPasswordLogin } from "./auth";
import { DOC_LABELS, getApplicantOverview } from "./applicants";
import * as catalog from "./catalog";
import * as storefront from "./storefront";
import { fromFormFile } from "./files";
import { handleUpload } from "./applicant-actions-core";

export type ApplicantPortal = "partner" | "mufassal";
const isApplicant = (p: string): p is ApplicantPortal => p === "partner" || p === "mufassal";

/** Documents an applicant may (re)upload, and which one carries an expiry date. */
const UPLOAD_TYPES: Record<ApplicantPortal, { docType: string; needsExpiry: boolean }[]> = {
  partner: [
    { docType: "cr", needsExpiry: true },
    { docType: "iban_certificate", needsExpiry: false },
    { docType: "ownership", needsExpiry: false },
  ],
  mufassal: [
    { docType: "national_id", needsExpiry: false },
    { docType: "freelance", needsExpiry: true },
    { docType: "iban_certificate", needsExpiry: false },
    { docType: "photo", needsExpiry: false },
  ],
};
const UPLOADABLE_STATUSES = ["pending", "under_review", "documents_required"];

// ---------- plumbing ----------

function corsOrigin(req: Request): string | null {
  const o = req.headers.get("origin");
  return o && config().appOrigins.includes(o) ? o : null;
}

function respond(req: Request, body: unknown, status = 200): Response {
  const h = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  const o = corsOrigin(req);
  if (o) {
    h.set("access-control-allow-origin", o);
    h.set("vary", "Origin");
  }
  return new Response(JSON.stringify(body), { status, headers: h });
}

const fail = (req: Request, status: number, error: string) => respond(req, { error }, status);
const notFound = (req: Request) => fail(req, 404, "غير موجود.");
const unauthorized = (req: Request) => fail(req, 401, "انتهت الجلسة. سجّل الدخول من جديد.");

export function apiPreflight(req: Request): Response {
  const h = new Headers({ "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "authorization, content-type", "access-control-max-age": "600" });
  const o = corsOrigin(req);
  if (o) {
    h.set("access-control-allow-origin", o);
    h.set("vary", "Origin");
  }
  return new Response(null, { status: 204, headers: h });
}

async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const v = await req.json();
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Same cap as the website's server actions (next.config bodySizeLimit): a few 10 MB documents plus fields. */
const MAX_FORM_BYTES = 45 * 1024 * 1024;
const TOO_LARGE = "too_large" as const;

/** Reads a multipart body, stopping as soon as it passes the cap, whatever Content-Length claims. */
async function readForm(req: Request): Promise<FormData | null | typeof TOO_LARGE> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_FORM_BYTES) return TOO_LARGE;
  if (!req.body) return null;
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_FORM_BYTES) {
        await reader.cancel();
        return TOO_LARGE;
      }
      chunks.push(value);
    }
    const body = Buffer.concat(chunks);
    return await new Response(body, { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData();
  } catch {
    return null;
  }
}

const tooLarge = (req: Request) => fail(req, 413, "حجم الطلب أكبر من المسموح. ارفع ملفات أصغر من 10 م.ب لكل مستند.");

/** Client address as the hosting proxy reports it (first X-Forwarded-For hop). */
function clientIp(req: Request): string {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
}

/** Code requests per client address, on top of the per-phone limit, so one script cannot cycle through numbers. */
const IP_OTP_MAX = 30;
const IP_OTP_WINDOW_MINUTES = 10;
async function clientOtpAllowed(req: Request): Promise<boolean> {
  const key = `otpip:${clientIp(req)}`;
  const r = await pool.query("select count(*)::int as n from rate_events where key = $1 and at > now() - make_interval(mins => $2)", [key, IP_OTP_WINDOW_MINUTES]);
  if (r.rows[0].n >= IP_OTP_MAX) return false;
  await pool.query("insert into rate_events (key) values ($1)", [key]);
  return true;
}

const str = (o: Record<string, unknown>, k: string) => (typeof o[k] === "string" ? (o[k] as string).trim() : "");

function bearerToken(req: Request): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "");
  return m ? m[1] : null;
}

async function bearer(req: Request, portal: Portal): Promise<SessionUser | null> {
  const t = bearerToken(req);
  return t ? ((await lookupSession(t, portal))?.user ?? null) : null;
}

const tooMany = "طلبت رموزاً كثيرة. حاول بعد 10 دقائق.";

// ---------- public ----------

export async function apiStores(req: Request): Promise<Response> {
  return respond(req, { stores: await listPublicStores() });
}

export async function apiLogout(req: Request): Promise<Response> {
  const t = bearerToken(req);
  if (t) await revokeSessionToken(t);
  return respond(req, { ok: true });
}

// ---------- customer ----------

export async function apiCustomerOtp(req: Request): Promise<Response> {
  const b = await readJson(req);
  if (!b) return fail(req, 400, "طلب غير صالح.");
  const purpose = str(b, "purpose");
  if (purpose !== "register" && purpose !== "login") return fail(req, 400, "طلب غير صالح.");
  const phone = normalisePhone(str(b, "phone"));
  if (!phone) return fail(req, 400, "رقم الجوال غير صحيح. مثال: 05XXXXXXXX");
  const exists = await customerExists(phone);
  if (purpose === "register" && exists) return fail(req, 409, "هذا الرقم مسجّل لدينا. سجّل الدخول بدلاً من ذلك.");
  if (purpose === "login" && !exists) return fail(req, 404, "لا يوجد حساب بهذا الرقم. أنشئ حساباً جديداً.");
  if (!(await clientOtpAllowed(req))) return fail(req, 429, tooMany);
  const sent = await issueOtp(phone, purpose);
  if (!sent.ok) return fail(req, 429, tooMany);
  return respond(req, { ok: true, phone, devCode: await latestDevCode(phone) });
}

export async function apiCustomerRegister(req: Request): Promise<Response> {
  const b = await readJson(req);
  if (!b) return fail(req, 400, "طلب غير صالح.");
  const r = await registerCustomer({ fullName: str(b, "fullName"), phone: str(b, "phone"), email: str(b, "email") || undefined, otp: str(b, "otp") });
  if (!r.ok) {
    const msg = r.reason === "otp_invalid" ? "الرمز غير صحيح أو انتهت صلاحيته." : r.reason === "phone_taken" ? "هذا الرقم مسجّل لدينا." : "تحقق من الاسم والجوال والبريد.";
    return fail(req, r.reason === "phone_taken" ? 409 : 400, msg);
  }
  return respond(req, { token: await issueSessionToken(r.userId, "customer") }, 201);
}

export async function apiCustomerLogin(req: Request): Promise<Response> {
  const b = await readJson(req);
  if (!b) return fail(req, 400, "طلب غير صالح.");
  const r = await loginCustomer({ phone: str(b, "phone"), otp: str(b, "otp") });
  if (!r.ok) return fail(req, r.reason === "no_account" ? 404 : 400, r.reason === "no_account" ? "لا يوجد حساب بهذا الرقم." : "الرمز غير صحيح أو انتهت صلاحيته.");
  return respond(req, { token: await issueSessionToken(r.userId, "customer") });
}

export async function apiCustomerMe(req: Request): Promise<Response> {
  const u = await bearer(req, "customer");
  if (!u) return unauthorized(req);
  return respond(req, { profile: await getCustomerProfile(u.id) });
}

// ---------- store and Mufassal ----------

export async function apiApplicantOtp(req: Request, portal: string): Promise<Response> {
  if (!isApplicant(portal)) return notFound(req);
  const b = await readJson(req);
  if (!b) return fail(req, 400, "طلب غير صالح.");
  if (!(await clientOtpAllowed(req))) return fail(req, 429, tooMany);
  const r = await sendApplicantCode(portal, str(b, "phone"));
  if (!r.ok) return fail(req, r.status, r.error);
  return respond(req, { ok: true, phone: r.phone, devCode: r.devCode });
}

export async function apiApplicantApply(req: Request, portal: string): Promise<Response> {
  if (!isApplicant(portal)) return notFound(req);
  const fd = await readForm(req);
  if (fd === TOO_LARGE) return tooLarge(req);
  if (!fd) return fail(req, 400, "طلب غير صالح.");
  const r = portal === "partner" ? await applyPartnerFromForm(fd) : await applyMufassalFromForm(fd);
  if (!r.ok) return respond(req, { errors: r.errors }, 400);
  return respond(req, { token: await issueSessionToken(r.userId, portal) }, 201);
}

export async function apiApplicantLogin(req: Request, portal: string): Promise<Response> {
  if (!isApplicant(portal)) return notFound(req);
  const b = await readJson(req);
  if (!b) return fail(req, 400, "طلب غير صالح.");
  const r = await startPasswordLogin(portal, str(b, "phone"), typeof b.password === "string" ? b.password : "");
  if (!r.ok) {
    if (r.reason === "locked") return fail(req, 423, "محاولات كثيرة خاطئة. حاول بعد 15 دقيقة.");
    if (r.reason === "rate_limited") return fail(req, 429, tooMany);
    return fail(req, 401, "رقم الجوال أو كلمة المرور غير صحيحة.");
  }
  // The challenge is HMAC-signed by the server; holding it proves only that the password step passed.
  return respond(req, { challenge: r.challenge, phone: r.phone, devCode: await latestDevCode(r.phone) });
}

export async function apiApplicantVerify(req: Request, portal: string): Promise<Response> {
  if (!isApplicant(portal)) return notFound(req);
  const b = await readJson(req);
  if (!b) return fail(req, 400, "طلب غير صالح.");
  const r = await finishPasswordLogin(portal, str(b, "challenge"), str(b, "otp"));
  if (!r.ok) return fail(req, 401, "الرمز غير صحيح أو انتهت صلاحيته.");
  return respond(req, { token: await issueSessionToken(r.userId, portal) });
}

export async function apiApplicantMe(req: Request, portal: string): Promise<Response> {
  if (!isApplicant(portal)) return notFound(req);
  const u = await bearer(req, portal);
  if (!u) return unauthorized(req);
  const a = await getApplicantOverview(portal, u.id);
  if (!a) return notFound(req);
  const canUpload = UPLOADABLE_STATUSES.includes(a.status);
  return respond(req, {
    account: {
      ...a,
      documents: a.documents.map((d) => ({ ...d, label: DOC_LABELS[d.docType] ?? d.docType })),
      canUpload,
      uploadTypes: canUpload ? UPLOAD_TYPES[portal].map((t) => ({ ...t, label: DOC_LABELS[t.docType] ?? t.docType })) : [],
    },
    user: { fullName: u.fullName, phone: u.phone },
  });
}

export async function apiApplicantDocuments(req: Request, portal: string): Promise<Response> {
  if (!isApplicant(portal)) return notFound(req);
  const u = await bearer(req, portal);
  if (!u) return unauthorized(req);
  const fd = await readForm(req);
  if (fd === TOO_LARGE) return tooLarge(req);
  if (!fd) return fail(req, 400, "طلب غير صالح.");
  const r = await handleUpload(portal, u.id, fd);
  return "ok" in r && r.ok ? respond(req, { ok: true }) : fail(req, 400, (r as { error: string }).error);
}

// ---------- store catalogue (partner app, approved stores only) ----------

function catalogFail(req: Request, f: catalog.Fail): Response {
  return respond(req, f.errors ? { error: f.error, errors: f.errors } : { error: f.error }, f.status);
}

function fabricInput(b: Record<string, unknown>): catalog.FabricInput {
  return {
    name: str(b, "name"),
    season: str(b, "season") as catalog.Season,
    color: str(b, "color"),
    material: str(b, "material"),
    price: str(b, "price"),
    active: typeof b.active === "boolean" ? b.active : undefined,
  };
}

export async function apiStoreCatalog(req: Request): Promise<Response> {
  const u = await bearer(req, "partner");
  if (!u) return unauthorized(req);
  const r = await catalog.getCatalogForPartner(u.id);
  return r.ok ? respond(req, { fabrics: r.fabrics, options: r.options }) : catalogFail(req, r);
}

export async function apiStoreFabricCreate(req: Request): Promise<Response> {
  const u = await bearer(req, "partner");
  if (!u) return unauthorized(req);
  const b = await readJson(req);
  if (!b) return fail(req, 400, "طلب غير صالح.");
  const r = await catalog.createFabric(u.id, fabricInput(b));
  return r.ok ? respond(req, { fabric: r.fabric }, 201) : catalogFail(req, r);
}

export async function apiStoreFabricUpdate(req: Request, fabricId: string): Promise<Response> {
  const u = await bearer(req, "partner");
  if (!u) return unauthorized(req);
  const b = await readJson(req);
  if (!b) return fail(req, 400, "طلب غير صالح.");
  const r = await catalog.updateFabric(u.id, fabricId, fabricInput(b));
  return r.ok ? respond(req, { fabric: r.fabric }) : catalogFail(req, r);
}

export async function apiStoreFabricDelete(req: Request, fabricId: string): Promise<Response> {
  const u = await bearer(req, "partner");
  if (!u) return unauthorized(req);
  const r = await catalog.deleteFabric(u.id, fabricId);
  return r.ok ? respond(req, { ok: true }) : catalogFail(req, r);
}

export async function apiStoreFabricPhoto(req: Request, fabricId: string): Promise<Response> {
  const u = await bearer(req, "partner");
  if (!u) return unauthorized(req);
  const fd = await readForm(req);
  if (fd === TOO_LARGE) return tooLarge(req);
  if (!fd) return fail(req, 400, "طلب غير صالح.");
  const r = await catalog.addFabricPhoto(u.id, fabricId, await fromFormFile(fd.get("file")));
  return r.ok ? respond(req, { fabric: r.fabric }) : catalogFail(req, r);
}

export async function apiStoreFabricPhotoDelete(req: Request, fabricId: string, photoId: string): Promise<Response> {
  const u = await bearer(req, "partner");
  if (!u) return unauthorized(req);
  const r = await catalog.removeFabricPhoto(u.id, fabricId, photoId);
  return r.ok ? respond(req, { fabric: r.fabric }) : catalogFail(req, r);
}

export async function apiStoreOptions(req: Request): Promise<Response> {
  const u = await bearer(req, "partner");
  if (!u) return unauthorized(req);
  const b = await readJson(req);
  if (!b || !Array.isArray(b.options)) return fail(req, 400, "طلب غير صالح.");
  const list = (b.options as unknown[]).map((o) => {
    const x = (o ?? {}) as Record<string, unknown>;
    return { code: typeof x.code === "string" ? x.code : "", extra: typeof x.extra === "string" ? x.extra : String(x.extra ?? "0") };
  });
  const r = await catalog.setStoreOptions(u.id, list);
  return r.ok ? respond(req, { ok: true }) : catalogFail(req, r);
}

// ---------- store front (partner app, approved stores only) ----------

export async function apiStoreFront(req: Request): Promise<Response> {
  const u = await bearer(req, "partner");
  if (!u) return unauthorized(req);
  const r = await storefront.getStorefront(u.id);
  return r.ok ? respond(req, { profile: r.profile, media: r.media, offer: r.offer }) : catalogFail(req, r);
}

export async function apiStoreFrontProfile(req: Request): Promise<Response> {
  const u = await bearer(req, "partner");
  if (!u) return unauthorized(req);
  const b = await readJson(req);
  if (!b) return fail(req, 400, "طلب غير صالح.");
  const r = await storefront.saveProfile(u.id, { contactPhone: str(b, "contactPhone"), whatsapp: str(b, "whatsapp"), district: str(b, "district"), hours: str(b, "hours") });
  return r.ok ? respond(req, { profile: r.profile }) : catalogFail(req, r);
}

export async function apiStoreFrontMedia(req: Request): Promise<Response> {
  const u = await bearer(req, "partner");
  if (!u) return unauthorized(req);
  const fd = await readForm(req);
  if (fd === TOO_LARGE) return tooLarge(req);
  if (!fd) return fail(req, 400, "طلب غير صالح.");
  const kind = String(fd.get("kind") ?? "") as storefront.MediaKind;
  const r = await storefront.addStoreMedia(u.id, kind, await fromFormFile(fd.get("file")));
  return r.ok ? respond(req, { media: r.media }, 201) : catalogFail(req, r);
}

export async function apiStoreFrontMediaDelete(req: Request, mediaId: string): Promise<Response> {
  const u = await bearer(req, "partner");
  if (!u) return unauthorized(req);
  const r = await storefront.removeStoreMedia(u.id, mediaId);
  return r.ok ? respond(req, { media: r.media }) : catalogFail(req, r);
}

export async function apiStoreFrontOffer(req: Request): Promise<Response> {
  const u = await bearer(req, "partner");
  if (!u) return unauthorized(req);
  const b = await readJson(req);
  if (!b) return fail(req, 400, "طلب غير صالح.");
  const r = await storefront.setOffer(u.id, {
    title: str(b, "title"),
    percent: typeof b.percent === "number" ? String(b.percent) : str(b, "percent"),
    scope: str(b, "scope") as storefront.OfferScope,
    startsOn: str(b, "startsOn"),
    endsOn: str(b, "endsOn"),
  });
  return r.ok ? respond(req, { offer: r.offer }) : catalogFail(req, r);
}

export async function apiStoreFrontOfferDelete(req: Request): Promise<Response> {
  const u = await bearer(req, "partner");
  if (!u) return unauthorized(req);
  const r = await storefront.clearOffer(u.id);
  return r.ok ? respond(req, { ok: true }) : catalogFail(req, r);
}

// ---------- public store page ----------

export async function apiPublicStore(req: Request, storeId: string): Promise<Response> {
  const page = await catalog.getPublicStore(storeId);
  return page ? respond(req, page) : notFound(req);
}

/** Fabric photo bytes. Public while the store is approved; a short cache so a suspension takes effect quickly. */
export async function apiFabricMedia(req: Request, photoId: string): Promise<Response> {
  return mediaResponse(req, await catalog.readFabricPhoto(photoId));
}

/** Store banner, logo or gallery photo bytes, under the same rules as fabric photos. */
export async function apiStoreMedia(req: Request, mediaId: string): Promise<Response> {
  return mediaResponse(req, await storefront.readStoreMedia(mediaId));
}

function mediaResponse(req: Request, p: { bytes: Buffer; mime: string } | null): Response {
  if (!p) return notFound(req);
  const h = new Headers({ "content-type": p.mime, "cache-control": "public, max-age=300", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'" });
  const o = corsOrigin(req);
  if (o) {
    h.set("access-control-allow-origin", o);
    h.set("vary", "Origin");
  }
  return new Response(new Uint8Array(p.bytes), { status: 200, headers: h });
}
