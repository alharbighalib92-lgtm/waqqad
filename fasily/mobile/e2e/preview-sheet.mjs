// Lays the journey screenshots (e2e/shots, from `SHOTS=1 npm run e2e`) into phone frames, one sheet per app.
// Run from fasily/mobile: node e2e/preview-sheet.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const shots = path.join(here, "shots");
const font = (pkg, file) => "file://" + path.resolve(here, "../node_modules/@expo-google-fonts", pkg, file);

const SHEETS = [
  {
    file: "sheet-customer.png",
    title: "تطبيق العميل",
    note: "فَصْلِي · sa.fasily.customer",
    screens: [
      ["c1-home", "الرئيسية"],
      ["c2-stores-empty", "لا متجر قبل الاعتماد"],
      ["c3-code", "التسجيل برمز الجوال"],
      ["c4-card", "بطاقة العميل"],
      ["c5-stores-approved", "المتجر بعد اعتماده"],
    ],
  },
  {
    file: "sheet-partner.png",
    title: "تطبيق التاجر",
    note: "فَصْلِي للتجار · sa.fasily.partner",
    screens: [
      ["p1-welcome", "الترحيب"],
      ["p2-step1", "طلب الانضمام، الخطوة 1"],
      ["p3-documents", "رفع المستندات"],
      ["p4-status-review", "تحت المراجعة"],
      ["p5-status-approved", "بعد اعتماد المالك"],
    ],
  },
  {
    file: "sheet-mufassal.png",
    title: "تطبيق المفصّل",
    note: "فَصْلِي للمفصّل · sa.fasily.mufassal",
    screens: [
      ["m1-welcome", "الترحيب"],
      ["m2-area", "منطقة العمل"],
      ["m3-server-error", "خطأ يعيدك لخطوته"],
      ["m4-status", "حالة الطلب"],
    ],
  },
  {
    file: "sheet-store.png",
    title: "المتجر والأقمشة",
    note: "sa.fasily.partner → sa.fasily.customer",
    screens: [
      ["p6-fabric-editor", "التاجر: إضافة قماش وصوره"],
      ["p7-fabrics", "التاجر: قائمة الأقمشة"],
      ["p8-options", "التاجر: خيارات التفصيل"],
      ["c6-store", "العميل: صفحة المتجر"],
      ["c6b-store-options", "العميل: خيارات المتجر"],
      ["c7-fabric-sheet", "العميل: تفاصيل القماش"],
    ],
  },
  {
    file: "sheet-storefront.png",
    title: "واجهة المتجر والشعار",
    note: "sa.fasily.partner → sa.fasily.customer",
    screens: [
      ["p9-storefront", "التاجر: البنر والشعار والتواصل"],
      ["p10-offer", "التاجر: العرض"],
      ["c1-home", "العميل: الرئيسية بالشعار الجديد"],
      ["c5-stores-approved", "العميل: بطاقة المتجر"],
      ["c5b-store-front", "العميل: واجهة المتجر"],
      ["c7-fabric-sheet", "العميل: السعر بعد الخصم"],
    ],
  },
];

const html = (s) => `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><style>
@font-face { font-family: Kufi; src: url("${font("noto-kufi-arabic", "700Bold/NotoKufiArabic_700Bold.ttf")}"); }
@font-face { font-family: Plex; src: url("${font("ibm-plex-sans-arabic", "400Regular/IBMPlexSansArabic_400Regular.ttf")}"); }
@font-face { font-family: Plex; font-weight: 600; src: url("${font("ibm-plex-sans-arabic", "600SemiBold/IBMPlexSansArabic_600SemiBold.ttf")}"); }
* { box-sizing: border-box; margin: 0; }
body { background: #f4f4f5; font-family: Plex; color: #000; padding: 56px 64px 64px; width: max-content; }
header { display: flex; align-items: baseline; gap: 20px; margin-bottom: 40px; }
h1 { font-family: Kufi; font-size: 40px; line-height: 1.5; }
header p { color: #6b6b70; font-size: 18px; direction: ltr; }
.row { display: flex; gap: 40px; }
figure { display: flex; flex-direction: column; align-items: center; gap: 18px; }
.phone { width: 300px; height: 649px; border-radius: 46px; background: #000; padding: 10px; box-shadow: 0 30px 60px -30px rgba(0,0,0,.45); }
.phone img { width: 280px; height: 629px; border-radius: 37px; display: block; object-fit: cover; object-position: top; }
figcaption { font-weight: 600; font-size: 18px; }
.seam { border-top: 2px dashed #dcdcdf; margin: 0 0 40px; }
</style></head><body>
<header><h1>${s.title}</h1><p>${s.note}</p></header><div class="seam"></div>
<div class="row">${s.screens
  .map(([f, c]) => `<figure><div class="phone"><img src="file://${path.join(shots, f + ".png")}"></div><figcaption>${c}</figcaption></figure>`)
  .join("")}</div></body></html>`;

const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM ?? "/opt/pw-browsers/chromium" });
const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 800, height: 600 } });
for (const s of SHEETS) {
  const missing = s.screens.filter(([f]) => !fs.existsSync(path.join(shots, f + ".png")));
  if (missing.length) throw new Error(`missing screenshots: ${missing.map(([f]) => f).join(", ")} — run SHOTS=1 npm run e2e first`);
  const tmp = path.join(shots, s.file.replace(".png", ".html"));
  fs.writeFileSync(tmp, html(s));
  await page.goto("file://" + tmp);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(shots, s.file), fullPage: true });
  console.log("wrote", path.join(shots, s.file));
}
await browser.close();
