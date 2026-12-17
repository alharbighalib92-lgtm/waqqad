import { test, expect, type Browser, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { OWNER } from "./global-setup";
import { API, APPS } from "./playwright.config";

const PDF = path.resolve(__dirname, "../../app/tests/e2e/doc.pdf");
const PHOTOS = [path.resolve(__dirname, "fabric-1.jpg"), path.resolve(__dirname, "fabric-2.jpg")];
const SHOP = { banner: path.resolve(__dirname, "shop-banner.jpg"), logo: path.resolve(__dirname, "shop-logo.jpg") };

async function choose(page: Page, button: string, file: string) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: button, exact: true }).click();
  await (await chooser).setFiles(file);
}
const TRADE = "خياط الأناقة";
const at = (app: keyof typeof APPS, p = "/") => `http://localhost:${APPS[app]}${p}`;

/** Test builds show the SMS code on screen ("بيئة اختبار: الرمز هو …"); production builds never do. */
async function devCode(page: Page) {
  const n = page.getByText("الرمز هو").last();
  await expect(n).toBeVisible();
  return (await n.textContent())!.match(/\d{6}/)![0];
}

async function fresh(browser: Browser) {
  return (await browser.newContext()).newPage();
}

async function pick(page: Page, label: string, item: string) {
  await page.getByRole("button", { name: label, exact: true }).click();
  await page.getByRole("button", { name: item, exact: true }).click();
}

async function attach(page: Page, label: string) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: `اختر ملف ${label}` }).click();
  const fc = await chooser;
  // Offer only what the server accepts (PDF, JPEG, PNG), so nobody fills six steps to be refused at the end.
  expect(await fc.element().getAttribute("accept")).not.toMatch(/heic|webp/i);
  await fc.setFiles(PDF);
  await expect(page.getByRole("button", { name: new RegExp(`^${label}: doc\\.pdf`) })).toBeVisible();
}

/** With SHOTS=1 the journey also saves the screens shown to the owner (e2e/shots, git-ignored). */
async function snap(page: Page, name: string, settle = 900) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(settle);
  await page.screenshot({ path: path.join(__dirname, "shots", `${name}.png`) });
}

async function addPhoto(page: Page, file: string, count: number) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "إضافة صورة" }).click();
  await (await chooser).setFiles(file);
  await expect(page.getByLabel("صورة القماش")).toHaveCount(count);
}

async function newFabric(page: Page, f: { name: string; season: string; color: string; material: string; price: string }) {
  await page.getByRole("button", { name: "إضافة قماش" }).click();
  await page.getByLabel("اسم القماش").fill(f.name);
  await page.getByRole("tab", { name: f.season }).click();
  await page.getByLabel("اللون").fill(f.color);
  await page.getByLabel("نوع القماش").fill(f.material);
  await page.getByLabel("السعر (ريال)").fill(f.price);
  await page.getByRole("button", { name: "حفظ ومتابعة" }).click();
  await expect(page.getByText("الصور", { exact: true })).toBeVisible();
}

const next = (page: Page) => page.getByRole("button", { name: "التالي", exact: true }).click();

async function verifyPhone(page: Page, phone: string) {
  await page.getByLabel("رقم الجوال").fill(phone);
  await page.getByRole("button", { name: "أرسل رمز التحقق" }).click();
  await page.getByLabel("رمز التحقق").fill(await devCode(page));
}

test("three separate apps on one server: register, apply, owner approves, store appears", async ({ browser }) => {
  // 1. Customer app: browse without an account, then register with an SMS code.
  const customer = await fresh(browser);
  await customer.goto(at("customer"));
  await snap(customer, "c1-home", 3200);
  await customer.goto(at("customer", "/stores"));
  // First API call: the dev server compiles the route on demand, which can take longer than the default wait.
  await expect(customer.getByText("لا توجد متاجر معتمدة بعد")).toBeVisible({ timeout: 30_000 });
  await customer.goto(at("customer", "/account"));
  await snap(customer, "c2-stores-empty");
  await customer.getByRole("tab", { name: "حساب جديد" }).click();
  await customer.getByLabel("الاسم الكامل").fill("أحمد علي");
  await customer.getByLabel("رقم الجوال").fill("0551234567");
  await customer.getByRole("button", { name: "أرسل رمز التحقق" }).click();
  await customer.getByLabel("رمز التحقق").fill(await devCode(customer));
  await snap(customer, "c3-code", 400);
  await customer.getByRole("button", { name: "إنشاء الحساب" }).click();
  await expect(customer.getByText("بطاقة العميل")).toBeVisible();
  await expect(customer.getByText("FC-000001")).toBeVisible();
  await snap(customer, "c4-card");

  // 2. Partner app: the five-step store application with documents.
  const partner = await fresh(browser);
  await partner.goto(at("partner"));
  await snap(partner, "p1-welcome", 3200);
  await partner.getByRole("button", { name: "سجّل متجرك" }).click();
  await partner.getByLabel("اسم صاحب المنشأة").fill("سالم التاجر");
  await verifyPhone(partner, "0557778899");
  await partner.getByLabel("البريد الإلكتروني").fill("salem@example.com");
  // Typed on an Arabic keyboard: the same keystrokes must sign in later.
  await partner.getByLabel("كلمة المرور").fill("Tailor٢٠٢٦");
  await snap(partner, "p2-step1", 400);
  await next(partner);
  await partner.getByLabel("الاسم التجاري").fill(TRADE);
  await partner.getByLabel("رقم السجل التجاري").fill("1010123456");
  await partner.getByLabel("تاريخ انتهاء السجل").fill("20280115");
  await partner.getByLabel("العنوان الوطني المختصر").fill("rrrd2929");
  await pick(partner, "المدينة", "الرياض");
  await partner.getByLabel("نبذة عن المتجر").fill("تفصيل ثياب رجالية بأقمشة يابانية وإنجليزية.");
  await next(partner);
  await partner.getByLabel("رقم الآيبان").fill("SA0380000000608010167519");
  await pick(partner, "البنك", "مصرف الراجحي");
  await next(partner);
  // Skipping a required document is caught before the request leaves the phone.
  await next(partner);
  await expect(partner.getByText("أرفق هذا المستند.").first()).toBeVisible();
  await attach(partner, "السجل التجاري");
  await attach(partner, "شهادة الآيبان من البنك");
  await snap(partner, "p3-documents");
  await next(partner);
  await partner.getByRole("button", { name: "إرسال الطلب للمراجعة" }).click();
  await expect(partner.getByText("يلزم الموافقة على الشروط")).toBeVisible();
  await partner.getByRole("checkbox").click();
  await partner.getByRole("button", { name: "إرسال الطلب للمراجعة" }).click();
  await expect(partner.getByText("مسار الطلب")).toBeVisible();
  await expect(partner.getByText(TRADE)).toBeVisible();
  await expect(partner.getByText("تحت المراجعة").first()).toBeVisible();
  await snap(partner, "p4-status-review");

  // 3. Not approved yet: the customer app still lists no store.
  await customer.goto(at("customer", "/stores"));
  await expect(customer.getByText("لا توجد متاجر معتمدة بعد")).toBeVisible();

  // 4. The owner approves on the website (the owner dashboard is web only).
  const owner = await fresh(browser);
  await owner.goto(`${API}/owner/login`);
  await owner.getByLabel("رقم الجوال").fill(OWNER.phone);
  await owner.getByLabel("كلمة المرور").fill(OWNER.password);
  await owner.getByRole("button", { name: "متابعة" }).click();
  await owner.getByLabel("رمز التحقق").fill(await devCode(owner));
  await owner.getByRole("button", { name: "دخول" }).click();
  await owner.waitForURL(/\/owner$/);
  await owner.goto(`${API}/owner/applications?status=pending`);
  await owner.getByRole("link", { name: TRADE }).click();
  await owner.getByRole("button", { name: "بدء التحقق" }).click();
  await owner.getByRole("button", { name: "اعتماد" }).click();
  await expect(owner.getByRole("button", { name: "إيقاف الحساب" })).toBeVisible();

  // 5. The partner signs in again on a new phone (password, then SMS code) and sees the approval.
  const partner2 = await fresh(browser);
  await partner2.goto(at("partner"));
  await partner2.getByRole("button", { name: "لدي حساب، تسجيل الدخول" }).click();
  await partner2.getByLabel("رقم الجوال").fill("0557778899");
  await partner2.getByLabel("كلمة المرور").fill("wrong-pass1");
  await partner2.getByRole("button", { name: "متابعة" }).click();
  await expect(partner2.getByText("رقم الجوال أو كلمة المرور غير صحيحة.")).toBeVisible();
  await partner2.getByLabel("كلمة المرور").fill("Tailor٢٠٢٦");
  await partner2.getByRole("button", { name: "متابعة" }).click();
  await partner2.getByLabel("رمز التحقق").fill(await devCode(partner2));
  await partner2.getByRole("button", { name: "دخول" }).click();
  await expect(partner2.getByText("معتمد", { exact: true }).first()).toBeVisible();
  // Approved accounts no longer upload documents from the app.
  await expect(partner2.getByText("رفع مستند")).toHaveCount(0);
  await snap(partner2, "p5-status-approved");

  // 6. The approved store sets up its catalogue: one visible fabric with photos, one left hidden, and options.
  await partner2.getByRole("button", { name: "الأقمشة", exact: true }).click();
  await expect(partner2.getByText("لا توجد أقمشة بعد")).toBeVisible();
  await newFabric(partner2, { name: "ياباني ناعم", season: "صيفي", color: "أبيض", material: "قطن ياباني", price: "٢٥٠" });
  // A fabric cannot go public without a photo.
  await expect(partner2.getByRole("switch", { name: "ظاهر للعملاء" })).toBeDisabled();
  await addPhoto(partner2, PHOTOS[0], 1);
  // A full-resolution camera photo (over the server's 5 MB limit) is shrunk on the phone before upload.
  const big = path.join(test.info().outputDir, "camera-photo.jpg");
  const b64 = await partner2.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 4000;
    c.height = 3000;
    const g = c.getContext("2d")!;
    const img = g.createImageData(c.width, c.height);
    for (let k = 0; k < img.data.length; k++) img.data[k] = (k * 2654435761) >>> 24;
    g.putImageData(img, 0, 0);
    const blob: Blob = await new Promise((r) => c.toBlob((x) => r(x!), "image/jpeg", 0.97));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = "";
    for (let k = 0; k < bytes.length; k += 0x8000) bin += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
    return btoa(bin);
  });
  fs.mkdirSync(path.dirname(big), { recursive: true });
  fs.writeFileSync(big, Buffer.from(b64, "base64"));
  expect(fs.statSync(big).size).toBeGreaterThan(5 * 1024 * 1024);
  await addPhoto(partner2, big, 2);
  await partner2.getByRole("button", { name: "حذف الصورة" }).last().click();
  await expect(partner2.getByLabel("صورة القماش")).toHaveCount(1);
  await addPhoto(partner2, PHOTOS[1], 2);
  await partner2.getByRole("switch", { name: "ظاهر للعملاء" }).click();
  await snap(partner2, "p6-fabric-editor");
  await partner2.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(partner2.getByText("حُفظ القماش.")).toBeVisible();
  await partner2.getByRole("button", { name: "رجوع" }).click();
  await newFabric(partner2, { name: "صوف إنجليزي", season: "شتوي", color: "رمادي", material: "صوف", price: "420.50" });
  await partner2.getByRole("button", { name: "رجوع" }).click();
  await expect(partner2.getByText("ياباني ناعم")).toBeVisible();
  await expect(partner2.getByText("250 ر.س")).toBeVisible();
  await expect(partner2.getByText("متاح", { exact: true })).toHaveCount(1);
  await expect(partner2.getByText("مخفي", { exact: true })).toHaveCount(1);
  await snap(partner2, "p7-fabrics");
  await partner2.getByRole("button", { name: "رجوع" }).click();
  await partner2.getByRole("button", { name: "خيارات التفصيل" }).click();
  await partner2.getByRole("checkbox", { name: "الياقة عادي", exact: true }).click();
  await partner2.getByRole("checkbox", { name: "الصدر مثلث سحاب", exact: true }).click();
  await partner2.getByLabel("السعر الإضافي لـ مثلث سحاب", { exact: true }).fill("15");
  await partner2.getByRole("checkbox", { name: "الجيب دائري جيب قلم", exact: true }).click();
  await partner2.getByRole("checkbox", { name: "الكم كبك", exact: true }).click();
  await partner2.getByLabel("السعر الإضافي لـ كبك", { exact: true }).fill("20");
  await snap(partner2, "p8-options", 600);
  await partner2.getByRole("button", { name: /^حفظ الخيارات/ }).click();
  await expect(partner2.getByText("حُفظت خيارات التفصيل.")).toBeVisible();

  // 6b. Store front: banner, logo, a shop photo, contact details and a 20% summer offer.
  await partner2.getByRole("button", { name: "رجوع" }).click();
  await partner2.getByRole("button", { name: "واجهة المتجر", exact: true }).click();
  await choose(partner2, "إضافة بنر", SHOP.banner);
  await expect(partner2.getByLabel("بنر المتجر")).toBeVisible();
  await choose(partner2, "إضافة شعار", SHOP.logo);
  await expect(partner2.getByLabel("شعار المتجر")).toBeVisible();
  await choose(partner2, "إضافة صورة للمعرض", PHOTOS[1]);
  await expect(partner2.getByLabel("صورة من المعرض")).toHaveCount(1);
  await partner2.getByLabel("بنر المتجر").evaluate((el) => el.scrollIntoView({ block: "center" }));
  await snap(partner2, "p9-storefront", 1200);
  await partner2.getByLabel("رقم التواصل").fill("12345");
  await partner2.getByRole("button", { name: "حفظ معلومات التواصل" }).click();
  await expect(partner2.getByText("اكتب رقماً سعودياً", { exact: false })).toBeVisible();
  await partner2.getByLabel("رقم التواصل").fill("0551234567");
  await partner2.getByLabel("واتساب").fill("٠٥٥١٢٣٤٥٦٧");
  await partner2.getByLabel("الحي").fill("حي الملقا");
  await partner2.getByLabel("ساعات العمل").fill("4 م – 11 م");
  await partner2.getByRole("button", { name: "حفظ معلومات التواصل" }).click();
  await expect(partner2.getByText("حُفظت معلومات التواصل.")).toBeVisible();
  await partner2.getByLabel("عنوان العرض").fill("تخفيضات الصيف");
  await partner2.getByLabel("نسبة الخصم %").fill("20");
  await partner2.getByRole("tab", { name: "الصيفية" }).click();
  await expect(partner2.getByText("سيظهر للعميل هكذا: خصم 20% على الأقمشة الصيفية حتى", { exact: false })).toBeVisible();
  await partner2.getByRole("button", { name: "حفظ العرض" }).click();
  await expect(partner2.getByText("حُفظ العرض ويظهر للعملاء الآن.")).toBeVisible();
  await expect(partner2.getByText("يظهر للعملاء", { exact: true })).toBeVisible();
  await partner2.getByText("حُفظ العرض ويظهر للعملاء الآن.").evaluate((el) => el.scrollIntoView({ block: "center" }));
  await snap(partner2, "p10-offer", 600);

  // 7. The customer sees the store, its visible fabric with the full price, and the options with extras.
  await customer.goto(at("customer", "/stores"));
  await expect(customer.getByText(TRADE)).toBeVisible();
  await expect(customer.getByText("الرياض")).toBeVisible();
  await expect(customer.getByText("خصم 20%")).toBeVisible();
  await snap(customer, "c5-stores-approved", 1400);
  await customer.getByRole("link", { name: `متجر ${TRADE}` }).click();
  await expect(customer.getByText("ياباني ناعم")).toBeVisible();
  // The summer offer: 250 becomes 200, with the old price struck through.
  await expect(customer.getByText("200 ر.س")).toBeVisible();
  await expect(customer.getByText("250 ر.س")).toBeVisible();
  await expect(customer.getByText("تخفيضات الصيف")).toBeVisible();
  await expect(customer.getByRole("button", { name: "اتصال" })).toBeVisible();
  await expect(customer.getByRole("button", { name: "واتساب" })).toBeVisible();
  await expect(customer.getByText("ساعات العمل: 4 م – 11 م")).toBeVisible();
  await expect(customer.getByLabel("صورة 1 من المحل")).toBeVisible();
  await expect(customer.getByText("لا تقييمات بعد", { exact: false })).toBeVisible();
  await snap(customer, "c5b-store-front", 1600);
  await expect(customer.getByText("صوف إنجليزي")).toHaveCount(0);
  await expect(customer.getByText("مثلث سحاب")).toBeVisible();
  await expect(customer.getByText("إضافة 15 ر.س")).toBeVisible();
  await snap(customer, "c6-store", 1400);
  await customer.getByText("خيارات التفصيل").evaluate((el) => el.scrollIntoView({ block: "start" }));
  await snap(customer, "c6b-store-options", 600);
  await customer.getByRole("button", { name: "شتوي" }).click();
  await expect(customer.getByText("لا أقمشة لهذا الموسم")).toBeVisible();
  await customer.getByRole("button", { name: "الكل" }).click();
  await customer.getByRole("button", { name: "ياباني ناعم، 200 ر.س" }).click();
  await expect(customer.getByText("سعر الثوب مع التفصيل")).toBeVisible();
  await expect(customer.getByRole("button", { name: "الطلب يفتح قريباً" })).toBeDisabled();
  await expect(customer.getByLabel("صورة ياباني ناعم").first()).toBeVisible();
  await snap(customer, "c7-fabric-sheet", 2200);
  // The public JSON carries only the visible fabric; its photos load without a session and without EXIF.
  const storeId = customer.url().split("/store/")[1];
  const pub = await (await customer.request.get(`${API}/api/v1/stores/${storeId}`)).json();
  expect(pub.fabrics.map((f: { name: string }) => f.name)).toEqual(["ياباني ناعم"]);
  expect(pub.fabrics[0].price).toBe(25000);
  expect(pub.fabrics[0].salePrice).toBe(20000);
  expect(pub.store.contact).toEqual({ phone: "0551234567", whatsapp: "0551234567", district: "حي الملقا", hours: "4 م – 11 م" });
  const banner = await customer.request.get(`${API}${pub.store.bannerUrl}`);
  expect(banner.status()).toBe(200);
  expect(pub.options.find((o: { code: string }) => o.code === "chest_triangle_zip").extra).toBe(1500);
  const img = await customer.request.get(`${API}${pub.fabrics[0].photos[0].url}`);
  expect(img.status()).toBe(200);
  expect(img.headers()["content-type"]).toBe("image/jpeg");

  // 8. Mufassal app: the six-step application; a bad national ID comes back to step 1 from the server.
  const muf = await fresh(browser);
  await muf.goto(at("mufassal"));
  await snap(muf, "m1-welcome", 3200);
  await muf.getByRole("button", { name: "انضم كمفصّل" }).click();
  await muf.getByLabel("الاسم الكامل").fill("فهد المفصّل");
  await muf.getByLabel("رقم الهوية الوطنية أو الإقامة").fill("1012345678");
  await verifyPhone(muf, "0556667788");
  await muf.getByLabel("البريد الإلكتروني").fill("fahd@example.com");
  await muf.getByLabel("كلمة المرور").fill("Measure2026");
  await next(muf);
  await muf.getByLabel("رقم الوثيقة").fill("FL-552211");
  await muf.getByLabel("تاريخ الانتهاء").fill("20271231");
  await next(muf);
  await pick(muf, "المنطقة", "منطقة الرياض");
  await pick(muf, "المدينة", "الرياض");
  await muf.getByLabel("العنوان").fill("حي النرجس، شارع الثمامة");
  await snap(muf, "m2-area");
  await next(muf);
  await muf.getByLabel("رقم الآيبان").fill("SA4420000001234567891234");
  await pick(muf, "البنك", "البنك الأهلي السعودي");
  await next(muf);
  await attach(muf, "صورة الهوية أو الإقامة");
  await attach(muf, "وثيقة العمل الحر");
  await attach(muf, "شهادة الآيبان من البنك");
  await next(muf);
  await muf.getByRole("checkbox").click();
  await muf.getByRole("button", { name: "إرسال الطلب للمراجعة" }).click();
  await expect(muf.getByText("رقم الهوية أو الإقامة غير صحيح.")).toBeVisible();
  // The code already entered stays on screen after the jump back.
  await expect(muf.getByLabel("رمز التحقق")).toBeVisible();
  await snap(muf, "m3-server-error");
  await muf.getByLabel("رقم الهوية الوطنية أو الإقامة").fill("1012345672");
  for (let i = 0; i < 5; i++) await next(muf);
  await muf.getByRole("button", { name: "إرسال الطلب للمراجعة" }).click();
  await expect(muf.getByText("مسار الطلب")).toBeVisible();
  await expect(muf.getByText("فهد المفصّل").first()).toBeVisible();
  await snap(muf, "m4-status");
  await expect(muf.getByText("تحت المراجعة").first()).toBeVisible();

  // 9. A Mufassal session token does not open the partner API, and the stores list never leaks pending ones.
  const mufToken = await muf.evaluate(() => localStorage.getItem("fasily.mufassal.session"));
  expect(mufToken).toBeTruthy();
  const cross = await muf.request.get(`${API}/api/v1/partner/me`, { headers: { authorization: `Bearer ${mufToken}` } });
  expect(cross.status()).toBe(401);
  const own = await muf.request.get(`${API}/api/v1/mufassal/me`, { headers: { authorization: `Bearer ${mufToken}` } });
  expect(own.status()).toBe(200);
  const stores = await (await customer.request.get(`${API}/api/v1/stores`)).json();
  expect(stores.stores.map((s: { tradeName: string }) => s.tradeName)).toEqual([TRADE]);
});
