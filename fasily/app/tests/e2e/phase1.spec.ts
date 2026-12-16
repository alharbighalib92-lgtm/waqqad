import { test, expect, type Page, type Browser } from "@playwright/test";
import path from "node:path";
import { OWNER, STAFF } from "./global-setup";

const PDF = path.join(__dirname, "doc.pdf");
const TRADE = "متجر الأصيل للتفصيل";

async function devCode(page: Page) {
  const n = page.getByText("بيئة اختبار: الرمز هو").last();
  await expect(n).toBeVisible();
  return (await n.textContent())!.match(/\d{6}/)![0];
}

async function ownerPortalLogin(browser: Browser, who: { phone: string; password: string }) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto("/owner/login");
  await page.getByLabel("رقم الجوال").fill(who.phone);
  await page.getByLabel("كلمة المرور").fill(who.password);
  await page.getByRole("button", { name: "متابعة" }).click();
  await page.getByLabel("رمز التحقق").fill(await devCode(page));
  await page.getByRole("button", { name: "دخول" }).click();
  await page.waitForURL(/\/owner$/);
  return page;
}

test("Phase 1 journey: register, apply, verify, approve, suspend, permissions, settings", async ({ browser, page }) => {
  // 1. Customer registers with phone OTP.
  await page.goto("/register");
  await page.getByLabel("الاسم الكامل").fill("أحمد علي");
  await page.getByLabel("رقم الجوال").fill("0551112233");
  await page.getByRole("button", { name: "أرسل رمز التحقق" }).click();
  await page.getByLabel("رمز التحقق").fill(await devCode(page));
  await page.getByRole("button", { name: "إنشاء الحساب" }).click();
  await page.waitForURL(/\/account$/);
  await expect(page.getByText("FC-000001")).toBeVisible();

  // 2. A store applies.
  const partnerCtx = await browser.newContext();
  const partner = await partnerCtx.newPage();
  await partner.goto("/partner/apply");
  await partner.fill("input[name=ownerName]", "سعد التميمي");
  await partner.fill("input[name=phone]", "0552223344");
  await partner.getByRole("button", { name: "أرسل الرمز" }).click();
  await partner.fill("input[name=otp]", await devCode(partner));
  await partner.fill("input[name=email]", "store@example.com");
  await partner.fill("input[name=password]", "Store2026x");
  await partner.getByRole("button", { name: "التالي" }).click();
  await partner.fill("input[name=tradeName]", TRADE);
  await partner.fill("input[name=crNumber]", "1010123456");
  await partner.fill("input[name=crExpiry]", "2030-05-01");
  await partner.fill("input[name=nationalAddress]", "RRRD2929");
  await partner.selectOption("select[name=city]", "الرياض");
  await partner.fill("textarea[name=storeDescription]", "تفصيل ثياب رجالية");
  await partner.getByRole("button", { name: "التالي" }).click();
  await partner.fill("input[name=iban]", "SA0380000000608010167519");
  await partner.selectOption("select[name=bankName]", "مصرف الراجحي");
  await partner.getByRole("button", { name: "التالي" }).click();
  await partner.setInputFiles("input[name=cr]", PDF);
  await partner.setInputFiles("input[name=ibanCert]", PDF);
  await partner.getByRole("button", { name: "التالي" }).click();
  await partner.check("input[name=terms]");
  await partner.getByRole("button", { name: "إرسال الطلب" }).click();
  await partner.waitForURL(/\/partner$/);

  // 3. Not public before approval.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/stores");
  await expect(visitor.getByText(TRADE)).toHaveCount(0);

  // 4. Owner (password + SMS code) reviews and approves.
  const owner = await ownerPortalLogin(browser, OWNER);
  await owner.goto("/owner/applications?status=pending");
  await owner.getByRole("link", { name: TRADE }).click();
  // The owner may see the full IBAN (spec §7.1); staff without the finance permission may not (step 8).
  await expect(owner.getByText("SA0380000000608010167519")).toBeVisible();
  await owner.getByRole("button", { name: "بدء التحقق" }).click();
  await owner.getByRole("button", { name: "اعتماد" }).click();
  await expect(owner.getByRole("button", { name: "إيقاف الحساب" })).toBeVisible();

  // 5. Visible to visitors once approved.
  await visitor.reload();
  await expect(visitor.getByText(TRADE)).toBeVisible();

  // 6. Suspended with a reason → hidden again.
  await owner.getByRole("button", { name: "إيقاف الحساب" }).click();
  await owner.getByPlaceholder("يظهر هذا النص لصاحب الطلب.").fill("مخالفة شروط الجودة");
  await owner.getByRole("button", { name: "تأكيد: إيقاف الحساب" }).click();
  await expect(owner.getByRole("button", { name: "إعادة التفعيل" })).toBeVisible();
  await visitor.reload();
  await expect(visitor.getByText(TRADE)).toHaveCount(0);

  // 7. A partner session cannot open the owner portal or a document by URL.
  const r = await partner.goto("/owner/applications");
  expect(r?.status() === 404 || /\/owner\/login/.test(partner.url())).toBe(true);
  await expect(partner.getByText(TRADE)).toHaveCount(0);
  const docHref = await owner.getByRole("link", { name: "فتح" }).first().getAttribute("href");
  const asPartner = await partner.request.get(docHref!);
  expect(asPartner.status()).toBe(404);
  const asOwner = await owner.request.get(docHref!);
  expect(asOwner.status()).toBe(200);

  // 8. Staff with no permissions sees an empty portal and is refused every section by URL.
  const staff = await ownerPortalLogin(browser, STAFF);
  await expect(staff.getByRole("link", { name: "طلبات التسجيل" })).toHaveCount(0);
  for (const url of ["/owner/applications", "/owner/staff", "/owner/settings", "/owner/audit"]) {
    const r = await staff.goto(url);
    expect(r?.status(), url).toBe(404);
  }

  // 8b. Owner grants only "review applications" from the staff page → staff sees the queue, IBAN masked, no suspend power.
  await owner.goto("/owner/staff");
  const card = owner.locator("form", { has: owner.locator('input[value="verification.review"]') }).first();
  await card.locator('input[value="verification.review"]').check();
  await card.getByRole("button", { name: "حفظ الصلاحيات" }).click();
  await expect(card.locator('input[value="verification.review"]')).toBeChecked();
  await staff.goto("/owner/applications");
  await staff.getByRole("link", { name: TRADE }).click();
  await expect(staff.getByText(/SA••.*7519/)).toBeVisible();
  await expect(staff.getByText("SA0380000000608010167519")).toHaveCount(0);
  await expect(staff.getByText("لا توجد إجراءات متاحة لك في هذه الحالة.")).toBeVisible();

  // 9. Owner changes the commission with an SMS code → history shows old, new, actor.
  await owner.goto("/owner/settings");
  const row = owner.locator('[data-setting="commission_rate"]');
  await expect(row.locator("[data-value]")).toHaveText("12٪");
  await row.getByRole("button", { name: "تعديل" }).click();
  await row.locator("input[name=value]").fill("10");
  await row.getByRole("button", { name: "إرسال رمز إلى جوالي" }).click();
  await row.locator("input[name=otp]").fill(await devCode(owner));
  await row.getByRole("checkbox").check();
  await row.getByRole("button", { name: "حفظ التغيير" }).click();
  await expect(row.getByText("حُفظ التغيير وسُجّل في السجل.")).toBeVisible();
  await expect(row.locator("[data-value]")).toHaveText("10٪");
  const hist = owner.getByTestId("settings-history");
  await expect(hist.getByRole("row").nth(1)).toContainText("12٪");
  await expect(hist.getByRole("row").nth(1)).toContainText("10٪");
  await expect(hist.getByRole("row").nth(1)).toContainText(OWNER.fullName);

  // 10. The audit log recorded the decisions and the document open.
  await owner.goto("/owner/audit");
  await expect(owner.getByText("اعتماد حساب").first()).toBeVisible();
  await expect(owner.getByText("إيقاف حساب").first()).toBeVisible();
  await expect(owner.getByText("تعديل إعداد").first()).toBeVisible();
});
