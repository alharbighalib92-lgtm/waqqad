import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { pool } from "@/db/client";
import * as api from "@/server/api-v1";
import { transition } from "@/server/accounts";
import { latestDevCode } from "@/server/sms";
import { resetConfigForTests } from "@/server/config";
import { resetDb, makeUser, future, PDF, EXE } from "../helpers";

const URL_ = "http://api.test/api/v1/x";

function req(body?: unknown, opts: { token?: string; origin?: string; method?: string } = {}) {
  const h = new Headers();
  if (opts.token) h.set("authorization", `Bearer ${opts.token}`);
  if (opts.origin) h.set("origin", opts.origin);
  if (body instanceof FormData) return new Request(URL_, { method: "POST", body, headers: h });
  if (body !== undefined) h.set("content-type", "application/json");
  return new Request(URL_, { method: opts.method ?? (body === undefined ? "GET" : "POST"), body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body), headers: h });
}
const json = async (r: Response) => r.json() as Promise<Record<string, any>>;

async function registerCustomer(phone = "0551112233") {
  expect((await api.apiCustomerOtp(req({ phone, purpose: "register" }))).status).toBe(200);
  const code = (await latestDevCode("+966" + phone.slice(1)))!;
  return api.apiCustomerRegister(req({ fullName: "أحمد علي", phone, otp: code }));
}

function file(f: { name: string; type: string; bytes: Buffer }) {
  return new File([new Uint8Array(f.bytes)], f.name, { type: f.type });
}

async function partnerForm(phone = "0552223344", cr = PDF()) {
  await api.apiApplicantOtp(req({ phone }), "partner");
  const otp = (await latestDevCode("+966" + phone.slice(1)))!;
  const fd = new FormData();
  const fields: Record<string, string> = {
    ownerName: "سعد التميمي", phone, otp, email: "s@example.com", password: "Store2026x", tradeName: "متجر الأصيل",
    crNumber: "1010123456", crExpiry: future(), nationalAddress: "RRRD2929", city: "الرياض",
    iban: "SA0380000000608010167519", bankName: "مصرف الراجحي", storeDescription: "تفصيل ثياب رجالية", terms: "on",
  };
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  fd.set("cr", file(cr));
  fd.set("ibanCert", file(PDF()));
  return fd;
}

describe("API v1 for the mobile apps", () => {
  beforeEach(resetDb);
  afterEach(() => {
    delete process.env.APP_ORIGINS;
    resetConfigForTests();
  });

  it("registers a customer by OTP, returns a token, and the token reads the profile", async () => {
    const r = await registerCustomer();
    expect(r.status).toBe(201);
    const { token } = await json(r);
    const me = await api.apiCustomerMe(req(undefined, { token }));
    expect(me.status).toBe(200);
    expect((await json(me)).profile).toMatchObject({ fullName: "أحمد علي", customerNo: "FC-000001", phone: "+966551112233" });
  });

  it("creates nothing on a wrong OTP", async () => {
    await api.apiCustomerOtp(req({ phone: "0551112233", purpose: "register" }));
    const r = await api.apiCustomerRegister(req({ fullName: "أحمد علي", phone: "0551112233", otp: "000000x" }));
    expect(r.status).toBe(400);
    expect((await json(r)).error).toBeTruthy();
    expect((await pool.query("select count(*)::int n from users")).rows[0].n).toBe(0);
  });

  it("signs a customer in by OTP and logs out for real", async () => {
    await registerCustomer();
    expect((await api.apiCustomerOtp(req({ phone: "0551112233", purpose: "login" }))).status).toBe(200);
    const code = (await latestDevCode("+966551112233"))!;
    const { token } = await json(await api.apiCustomerLogin(req({ phone: "0551112233", otp: code })));
    expect((await api.apiCustomerMe(req(undefined, { token }))).status).toBe(200);
    expect((await api.apiLogout(req({}, { token }))).status).toBe(200);
    expect((await api.apiCustomerMe(req(undefined, { token }))).status).toBe(401);
  });

  it("answers garbage input with 400, never a crash", async () => {
    expect((await api.apiCustomerOtp(req("{not json"))).status).toBe(400);
    expect((await api.apiCustomerOtp(req([1, 2]))).status).toBe(400);
    expect((await api.apiCustomerOtp(req({ phone: "123", purpose: "register" }))).status).toBe(400);
    expect((await api.apiCustomerOtp(req({ phone: "0551112233", purpose: "owner" }))).status).toBe(400);
    expect((await api.apiApplicantLogin(req("nope"), "partner")).status).toBe(400);
  });

  it("takes a store application with files, returns a token, and shows it pending", async () => {
    const r = await api.apiApplicantApply(req(await partnerForm()), "partner");
    expect(r.status).toBe(201);
    const { token } = await json(r);
    const me = await json(await api.apiApplicantMe(req(undefined, { token }), "partner"));
    expect(me.account).toMatchObject({ status: "pending", displayName: "متجر الأصيل", canUpload: true });
    expect(me.account.documents.map((d: { docType: string }) => d.docType).sort()).toEqual(["cr", "iban_certificate"]);
  });

  it("refuses a disguised file in the application with the field's error", async () => {
    const r = await api.apiApplicantApply(req(await partnerForm("0552223344", EXE())), "partner");
    expect(r.status).toBe(400);
    expect((await json(r)).errors.cr).toBeTruthy();
  });

  it("refuses one portal's token on another portal's endpoint", async () => {
    const { token } = await json(await api.apiApplicantApply(req(await partnerForm()), "partner"));
    expect((await api.apiApplicantMe(req(undefined, { token }), "mufassal")).status).toBe(401);
    expect((await api.apiCustomerMe(req(undefined, { token }))).status).toBe(401);
    expect((await api.apiApplicantMe(req(undefined, { token: "forged" }), "partner")).status).toBe(401);
    expect((await api.apiApplicantMe(req(undefined, { token }), "owner" as never)).status).toBe(404);
  });

  it("signs a store in with password then the SMS code", async () => {
    await api.apiApplicantApply(req(await partnerForm()), "partner");
    expect((await api.apiApplicantLogin(req({ phone: "0552223344", password: "wrong-pass9" }), "partner")).status).toBe(401);
    const step1 = await api.apiApplicantLogin(req({ phone: "0552223344", password: "Store2026x" }), "partner");
    expect(step1.status).toBe(200);
    const { challenge } = await json(step1);
    const code = (await latestDevCode("+966552223344"))!;
    expect((await api.apiApplicantVerify(req({ challenge, otp: "000000" }), "partner")).status).toBe(401);
    const code2 = (await latestDevCode("+966552223344"))!;
    expect(code2).toBe(code);
    const ok = await api.apiApplicantVerify(req({ challenge, otp: code }), "partner");
    // A wrong attempt does not burn the code, so the right one still works.
    expect(ok.status).toBe(200);
    expect((await json(ok)).token).toBeTruthy();
  });

  it("lists only approved stores to visitors", async () => {
    const { token } = await json(await api.apiApplicantApply(req(await partnerForm()), "partner"));
    expect(token).toBeTruthy();
    expect((await json(await api.apiStores(req()))).stores).toEqual([]);
    const owner = await makeUser("owner", "+966500000001");
    const id = (await pool.query("select id from partners")).rows[0].id;
    await transition({ kind: "partner", id, to: "under_review", actorUserId: owner });
    await transition({ kind: "partner", id, to: "approved", actorUserId: owner });
    expect((await json(await api.apiStores(req()))).stores.map((s: { tradeName: string }) => s.tradeName)).toEqual(["متجر الأصيل"]);
  });

  it("uploads a requested document from the app", async () => {
    const { token } = await json(await api.apiApplicantApply(req(await partnerForm()), "partner"));
    const fd = new FormData();
    fd.set("docType", "ownership");
    fd.set("file", file(PDF("own.pdf")));
    expect((await api.apiApplicantDocuments(req(fd, { token }), "partner")).status).toBe(200);
    const bad = new FormData();
    bad.set("docType", "ownership");
    bad.set("file", file(EXE()));
    expect((await api.apiApplicantDocuments(req(bad, { token }), "partner")).status).toBe(400);
  });

  it("sends CORS headers only to listed origins", async () => {
    process.env.APP_ORIGINS = "http://localhost:8081";
    resetConfigForTests();
    const ok = await api.apiStores(req(undefined, { origin: "http://localhost:8081" }));
    expect(ok.headers.get("access-control-allow-origin")).toBe("http://localhost:8081");
    const no = await api.apiStores(req(undefined, { origin: "http://evil.example" }));
    expect(no.headers.get("access-control-allow-origin")).toBeNull();
    const pre = api.apiPreflight(req(undefined, { origin: "http://localhost:8081", method: "OPTIONS" }));
    expect(pre.status).toBe(204);
    expect(pre.headers.get("access-control-allow-headers")).toMatch(/authorization/i);
  });

  it("refuses an upload body over the size limit before reading it all", async () => {
    const fd = new FormData();
    fd.set("cr", new File([new Uint8Array(46 * 1024 * 1024)], "big.pdf", { type: "application/pdf" }));
    const r = await api.apiApplicantApply(req(fd), "partner");
    expect(r.status).toBe(413);
    expect((await json(r)).error).toMatch(/أكبر/);
  });

  it("caps code requests from one client across many phone numbers", async () => {
    const from = (phone: string) => {
      const r = req({ phone, purpose: "register" });
      r.headers.set("x-forwarded-for", "203.0.113.7, 10.0.0.1");
      return r;
    };
    for (let i = 0; i < 30; i++) expect((await api.apiCustomerOtp(from(`05500001${String(i).padStart(2, "0")}`))).status).toBe(200);
    expect((await api.apiCustomerOtp(from("0550000199"))).status).toBe(429);
    const appl = req({ phone: "0550000198" });
    appl.headers.set("x-forwarded-for", "203.0.113.7");
    expect((await api.apiApplicantOtp(appl, "partner")).status).toBe(429);
    // Another client is not affected.
    const other = req({ phone: "0550000197", purpose: "register" });
    other.headers.set("x-forwarded-for", "198.51.100.4");
    expect((await api.apiCustomerOtp(other)).status).toBe(200);
  });
});
